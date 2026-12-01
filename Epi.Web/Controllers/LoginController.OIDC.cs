using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using System.Web;
using System.Web.Mvc;
using Epi.Web.MVC.Models;
using Microsoft.IdentityModel.Tokens;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Epi.Web.MVC.Controllers
{
    [AllowCrossSite]
    public partial class LoginController
    {
        private const string SamsAttemptKey = "SamsSignInAttempt";
        private static readonly HttpClient SamsHttpClient = new HttpClient(new HttpClientHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false
        })
        {
            Timeout = TimeSpan.FromSeconds(15),
            MaxResponseContentBufferSize = 1024 * 1024
        };

        private bool UseSams => bool.TryParse(_settings["USE_SAMS_AUTHENTICATION"], out bool enabled) && enabled;

        [AllowAnonymous]
        public ActionResult SignOut()
        {
            return Redirect(_settings["SAMS_LOGOUT_URL"]);
        }

        [AllowAnonymous, HttpGet]
        public ActionResult SignIn()
        {
            if (!UseSams)
                return HttpNotFound();

            if (!TrySamsEndpoint("SAMS_ENDPOINT_AUTHORIZATION", out Uri authorization) ||
                !TrySamsEndpoint("SAMS_CALLBACK_URL", out Uri callback) ||
                !TrySamsEndpoint("SAMS_ENDPOINT_TOKEN", out _) ||
                !TrySamsEndpoint("SAMS_JWKS_URL", out _) ||
                !TrySamsEndpoint("SAMS_ISSUER", out _) ||
                string.IsNullOrWhiteSpace(_settings["SAMS_CLIENT_ID"]) ||
                string.IsNullOrWhiteSpace(_settings["SAMS_CLIENT_SECRET"]))
                return SamsFailure("Configuration incomplete");

            var attempt = new SamsAttempt();
            Session[SamsAttemptKey] = attempt;
            var url = new UriBuilder(authorization);
            var query = HttpUtility.ParseQueryString(url.Query);
            query["client_id"] = _settings["SAMS_CLIENT_ID"];
            query["redirect_uri"] = callback.AbsoluteUri;
            query["response_type"] = "code";
            query["scope"] = "openid profile email";
            query["state"] = attempt.State;
            query["nonce"] = attempt.Nonce;
            url.Query = query.ToString();
            return Redirect(url.Uri.AbsoluteUri);
        }

        [AllowAnonymous, HttpGet]
        public async Task<ActionResult> SignInCallback()
        {
            if (!UseSams)
                return HttpNotFound();

            var attempt = Session[SamsAttemptKey] as SamsAttempt;
            var states = Request.QueryString.GetValues("state");
            if (attempt == null || attempt.ExpiresUtc <= DateTime.UtcNow ||
                states == null || states.Length != 1 || !string.Equals(attempt.State, states[0], StringComparison.Ordinal))
                return SamsFailure("Invalid or expired state");

            // Consume a matched attempt even if the provider denied access or the exchange fails.
            Session.Remove(SamsAttemptKey);
            var codes = Request.QueryString.GetValues("code");
            if (Request.QueryString["error"] != null || codes == null || codes.Length != 1 || string.IsNullOrWhiteSpace(codes[0]))
                return SamsFailure("No authorization code");

            if (!TrySamsEndpoint("SAMS_ENDPOINT_TOKEN", out Uri tokenEndpoint) ||
                !TrySamsEndpoint("SAMS_JWKS_URL", out Uri jwksEndpoint) ||
                !TrySamsEndpoint("SAMS_ISSUER", out _) ||
                !TrySamsEndpoint("SAMS_CALLBACK_URL", out Uri callback) ||
                string.IsNullOrWhiteSpace(_settings["SAMS_CLIENT_ID"]) ||
                string.IsNullOrWhiteSpace(_settings["SAMS_CLIENT_SECRET"]))
                return SamsFailure("Configuration incomplete");

            string email;
            try
            {
                using (var form = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    { "client_id", _settings["SAMS_CLIENT_ID"] },
                    { "client_secret", _settings["SAMS_CLIENT_SECRET"] },
                    { "grant_type", "authorization_code" },
                    { "code", codes[0] },
                    { "redirect_uri", callback.AbsoluteUri }
                }))
                using (var response = await _samsHttpClient.PostAsync(tokenEndpoint, form))
                {
                    response.EnsureSuccessStatusCode();
                    var payload = ParseJson(await response.Content.ReadAsStringAsync());
                    var idToken = payload["id_token"];
                    if (idToken?.Type != JTokenType.String)
                        return SamsFailure("ID token missing");

                    var keySet = new JsonWebKeySet(await _samsHttpClient.GetStringAsync(jwksEndpoint));
                    email = ValidateSamsToken((string)idToken, keySet, attempt.Nonce);
                }
            }
            catch (Exception ex) when (ex is HttpRequestException || ex is OperationCanceledException ||
                ex is JsonException || ex is SecurityTokenException || ex is ArgumentException || ex is FormatException ||
                ex is OverflowException || ex is System.Security.Cryptography.CryptographicException)
            {
                return SamsFailure("Token exchange or validation failed");
            }

            try
            {
                var result = _isurveyFacade.GetAuthenticatedUser(email, true);
                if (result == null || !result.UserIsValid || result.User == null)
                    return SamsFailure("No mapped Web Enter account");

                SetTermOfUse();
                return result.User.ResetPassword
                    ? RequirePasswordReset(email, result.User)
                    : CompleteSignIn(email, result.User, "");
            }
            catch (Exception ex) when (ex is System.ServiceModel.CommunicationException || ex is TimeoutException)
            {
                return SamsFailure("Account lookup failed");
            }
        }

        private string ValidateSamsToken(string token, JsonWebKeySet keySet, string expectedNonce)
        {
            var handler = new JwtSecurityTokenHandler();
            if (!handler.CanReadToken(token) || token.Count(c => c == '.') != 2)
                throw new SecurityTokenException("Expected a signed ID token.");

            var jwt = handler.ReadJwtToken(token);
            var header = ParseJson(Base64UrlEncoder.Decode(jwt.RawHeader));
            var claims = ParseJson(Base64UrlEncoder.Decode(jwt.RawPayload));
            if (!string.Equals((string)header["alg"], SecurityAlgorithms.RsaSha256, StringComparison.Ordinal) ||
                header["crit"] != null)
                throw new SecurityTokenException("Unsupported ID token header.");

            bool IsClient(string value) => string.Equals(value, _settings["SAMS_CLIENT_ID"], StringComparison.Ordinal);
            handler.ValidateToken(token, new TokenValidationParameters
            {
                RequireSignedTokens = true,
                ValidateIssuerSigningKey = true,
                CryptoProviderFactory = new CryptoProviderFactory { CacheSignatureProviders = false },
                IssuerSigningKeys = keySet.Keys.Where(key => key.Kty == "RSA" &&
                    (string.IsNullOrEmpty(key.Use) || key.Use == "sig") &&
                    (string.IsNullOrEmpty(key.Alg) || key.Alg == SecurityAlgorithms.RsaSha256)),
                ValidateIssuer = true,
                ValidIssuer = _settings["SAMS_ISSUER"],
                ValidateAudience = true,
                AudienceValidator = (audiences, _, __) => audiences != null && audiences.Count() == 1 && IsClient(audiences.Single()),
                RequireExpirationTime = true,
                ValidateLifetime = true,
                ClockSkew = TimeSpan.FromMinutes(1)
            }, out _);

            if ((claims["azp"] != null && !IsClient((string)claims["azp"])) ||
                !string.Equals((string)claims["nonce"], expectedNonce, StringComparison.Ordinal) ||
                claims["iat"]?.Type != JTokenType.Integer ||
                (long)claims["iat"] > DateTimeOffset.UtcNow.AddMinutes(1).ToUnixTimeSeconds() ||
                !ReadClaim(claims, "sub", out _) ||
                !ReadClaim(claims, "email", out string email) ||
                claims["email_verified"]?.Type != JTokenType.Boolean || !(bool)claims["email_verified"])
                throw new SecurityTokenException("Required ID token claims are missing or invalid.");

            return email;
        }

        private static bool ReadClaim(JObject claims, string name, out string value)
        {
            var claim = claims[name];
            value = claim?.Type == JTokenType.String ? (string)claim : null;
            return !string.IsNullOrWhiteSpace(value) && value == value.Trim();
        }

        private static JObject ParseJson(string value)
        {
            return JObject.Parse(value, new JsonLoadSettings { DuplicatePropertyNameHandling = DuplicatePropertyNameHandling.Error });
        }

        private bool TrySamsEndpoint(string setting, out Uri uri)
        {
            return Uri.TryCreate(_settings[setting], UriKind.Absolute, out uri) &&
                uri.Scheme == Uri.UriSchemeHttps && string.IsNullOrEmpty(uri.UserInfo) && string.IsNullOrEmpty(uri.Fragment);
        }

        private ActionResult SamsFailure(string reason)
        {
            Trace.TraceWarning("SAMS sign-in rejected: {0}.", reason);
            ViewBag.ErrorName = "Unable to sign in with SAMS.";
            return View("Error");
        }

        [Serializable]
        private sealed class SamsAttempt
        {
            public readonly string State = Guid.NewGuid().ToString("N");
            public readonly string Nonce = Guid.NewGuid().ToString("N");
            public readonly DateTime ExpiresUtc = DateTime.UtcNow.AddMinutes(10);
        }
    }
}
