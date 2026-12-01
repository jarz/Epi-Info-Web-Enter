using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web;
using System.Web.Configuration;
using System.Web.Mvc;
using Epi.Web.Enter.Common.DTO;
using Epi.Web.Enter.Common.Message;
using Epi.Web.MVC.Controllers;
using Epi.Web.MVC.Models;
using Epi.Web.MVC.Test.Fakes;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace Epi.Web.MVC.Test.Controllers
{
    [TestFixture]
    public class LoginControllerTests
    {
        private const string Email = "alice@example.test";
        private const string Issuer = "https://sams.example.test";
        private const string ClientId = "synthetic-client";
        private const string Code = "synthetic-code";
        private const string WindowsName = @"SYNTHETIC\alice";
        private static readonly Uri TokenUrl = new Uri(Issuer + "/token");
        private static readonly Uri JwksUrl = new Uri(Issuer + "/jwks");
        private const string CallbackUrl = "https://enter.example.test/Login/Callback";

        private FakeSurveyFacade _facade;
        private TestLoginController _controller;
        private FakeHttpContext _context;
        private NameValueCollection _settings;
        private FakeSamsHandler _http;
        private HttpClient _client;
        private UserDTO _user;

        [SetUp]
        public void SetUp()
        {
            _settings = new NameValueCollection
            {
                { "SHOW_TERMS_OF_USE", "false" },
                { "SAMS_ENDPOINT_AUTHORIZATION", Issuer + "/authorize" },
                { "SAMS_ENDPOINT_TOKEN", TokenUrl.AbsoluteUri },
                { "SAMS_JWKS_URL", JwksUrl.AbsoluteUri },
                { "SAMS_ISSUER", Issuer },
                { "SAMS_CALLBACK_URL", CallbackUrl },
                { "SAMS_CLIENT_ID", ClientId },
                { "SAMS_CLIENT_SECRET", "synthetic-secret" }
            };
            _http = new FakeSamsHandler();
            _client = new HttpClient(_http);
            _facade = new FakeSurveyFacade();
            _controller = new TestLoginController(_facade, _settings, _client);
            _context = ControllerTestContext.Attach(_controller);
            _user = new UserDTO
            {
                UserId = 42, EmailAddress = Email, UserName = Email, UserHighestRole = 2,
                FirstName = "Alice", LastName = "Example", UGuid = Guid.NewGuid()
            };
        }

        [TearDown]
        public void TearDown()
        {
            _client.Dispose();
        }

        [TestCase("valid")]
        [TestCase("invalid")]
        [TestCase("reset")]
        public void Forms_post_only_issues_a_ticket_for_a_valid_user_without_a_pending_reset(string outcome)
        {
            const string password = "synthetic-password";
            var calls = 0;
            _user.ResetPassword = outcome == "reset";
            _facade.PasswordSignIn = (name, submittedPassword) =>
            {
                calls++;
                Assert.That(name, Is.EqualTo(Email));
                Assert.That(submittedPassword, Is.EqualTo(password));
                return new UserAuthenticationResponse { UserIsValid = outcome != "invalid", User = _user };
            };

            var model = new UserLoginModel { UserName = Email, Password = password };
            var result = _controller.Index(model, null, "fixture-form/2");

            Assert.That(calls, Is.EqualTo(1));
            if (outcome == "valid")
                AssertSignedIn(result, Email, "fixture-form");
            else
            {
                Assert.That(((ViewResult)result).ViewName, Is.EqualTo(outcome == "reset" ? "ResetPassword" : ""));
                Assert.That(model.ViewValidationSummary, Is.EqualTo(outcome == "invalid"));
                Assert.That(_controller.ModelState.IsValid, Is.EqualTo(outcome == "reset"));
                AssertSignedOut();
            }
        }

        [Test]
        public void Forms_post_rejects_missing_credentials_without_lookup()
        {
            var result = _controller.Index(new UserLoginModel { UserName = null, Password = "synthetic-password" }, null, null);
            Assert.That(result, Is.TypeOf<ViewResult>());
            Assert.That(_controller.ModelState.IsValid, Is.False);
            AssertSignedOut();
        }

        [TestCase("known")]
        [TestCase("unknown")]
        [TestCase("missing-directory-user")]
        [TestCase("anonymous")]
        public void Windows_get_requires_a_directory_identity_and_a_Web_Enter_account(string outcome)
        {
            _controller.Mode = AuthenticationMode.Windows;
            _context.User = new GenericPrincipal(
                new GenericIdentity(outcome == "anonymous" ? "" : WindowsName, "SyntheticWindows"), null);
            _controller.DirectoryEmail = outcome == "missing-directory-user" ? null : Email;
            if (outcome == "known")
                _facade.UserResponse.User.Add(_user);

            var result = _controller.Index(null, null);

            if (outcome == "known" || outcome == "unknown")
            {
                Assert.That(_controller.DirectoryAccounts, Is.EqualTo(new[] { WindowsName }));
                Assert.That(_facade.UserRequests, Has.Count.EqualTo(1));
                Assert.That(_facade.UserRequests[0].IsAuthenticated, Is.True);
                Assert.That(_facade.UserRequests[0].User.EmailAddress, Is.EqualTo(Email));
            }
            else
                Assert.That(_facade.UserRequests, Is.Empty);

            if (outcome == "known")
                AssertSignedIn(result, WindowsName, "");
            else
            {
                Assert.That(((ViewResult)result).ViewName, Is.EqualTo(outcome == "unknown" ? "Error" : "Index"));
                AssertSignedOut();
            }
        }

        [Test]
        public async Task Disabled_SAMS_does_not_redirect_or_exchange_a_code()
        {
            Assert.That(_controller.SignIn(), Is.TypeOf<HttpNotFoundResult>());
            Assert.That(await _controller.SignInCallback(), Is.TypeOf<HttpNotFoundResult>());
            Assert.That(_http.Requests, Is.Empty);
            AssertSignedOut();
        }

        [Test]
        public async Task SAMS_signs_in_a_verified_local_account_and_consumes_the_attempt()
        {
            var query = StartSamsSignIn();
            using (var signingKey = new RSACng(2048))
            {
                SetToken(signingKey, Claims(query["nonce"]));
                var lookups = 0;
                _facade.FederatedSignIn = (name, sams) =>
                {
                    lookups++;
                    Assert.That(name, Is.EqualTo(Email));
                    Assert.That(sams, Is.True);
                    return new UserAuthenticationResponse { UserIsValid = true, User = _user };
                };

                AssertSignedIn(await _controller.SignInCallback(), Email, "");
                Assert.That(_http.Requests, Is.EqualTo(new[] { TokenUrl, JwksUrl }));
                Assert.That(_http.TokenForm["grant_type"], Is.EqualTo("authorization_code"));
                Assert.That(_http.TokenForm["code"], Is.EqualTo(Code));
                Assert.That(_http.TokenForm["redirect_uri"], Is.EqualTo(CallbackUrl));
                Assert.That(_http.TokenForm["client_id"], Is.EqualTo(ClientId));

                AssertSamsError(await _controller.SignInCallback());
                Assert.That(lookups, Is.EqualTo(1));
                Assert.That(_controller.TicketNames, Has.Count.EqualTo(1));
                Assert.That(_http.Requests, Has.Count.EqualTo(2));
            }
        }

        [TestCase("missing-state", 0)]
        [TestCase("wrong-state", 0)]
        [TestCase("provider-denied", 0)]
        [TestCase("exchange-failed", 1)]
        [TestCase("malformed-response", 1)]
        public async Task SAMS_rejects_an_invalid_callback_before_user_lookup(string failure, int exchangeRequests)
        {
            StartSamsSignIn();
            switch (failure)
            {
                case "missing-state": _context.Request.QueryString.Remove("state"); break;
                case "wrong-state": _context.Request.QueryString["state"] = "not-our-state"; break;
                case "provider-denied": _context.Request.QueryString["error"] = "access_denied"; break;
                case "exchange-failed": _http.TokenStatus = HttpStatusCode.BadRequest; break;
                case "malformed-response": _http.TokenResponse = "not-json"; break;
            }

            AssertSamsError(await _controller.SignInCallback());
            Assert.That(_http.Requests, Has.Count.EqualTo(exchangeRequests));
            AssertSignedOut();
        }

        [TestCase("signature")]
        [TestCase("issuer")]
        [TestCase("audience")]
        [TestCase("expiry")]
        [TestCase("nonce")]
        [TestCase("missing-nonce")]
        [TestCase("missing-email")]
        [TestCase("unverified-email")]
        public async Task SAMS_rejects_invalid_ID_tokens_before_user_lookup(string failure)
        {
            var query = StartSamsSignIn();
            var claims = Claims(query["nonce"]);
            switch (failure)
            {
                case "issuer": claims["iss"] = "https://other.example.test"; break;
                case "audience": claims["aud"] = ClientId + "/"; break;
                case "expiry": claims["exp"] = DateTimeOffset.UtcNow.AddMinutes(-5).ToUnixTimeSeconds(); break;
                case "nonce": claims["nonce"] = "not-our-nonce"; break;
                case "missing-nonce": claims.Remove("nonce"); break;
                case "missing-email": claims.Remove("email"); break;
                case "unverified-email": claims["email_verified"] = false; break;
            }

            using (var trusted = new RSACng(2048))
            using (var other = failure == "signature" ? new RSACng(2048) : null)
            {
                SetToken(trusted, claims, other);

                AssertSamsError(await _controller.SignInCallback());
                Assert.That(_http.Requests, Is.EqualTo(new[] { TokenUrl, JwksUrl }));
                AssertSignedOut();
            }
        }

        [Test]
        public async Task SAMS_does_not_sign_in_a_verified_identity_without_a_local_account()
        {
            var query = StartSamsSignIn();
            using (var signingKey = new RSACng(2048))
            {
                SetToken(signingKey, Claims(query["nonce"]));
                var lookups = new List<string>();
                _facade.FederatedSignIn = (name, _) =>
                {
                    lookups.Add(name);
                    return new UserAuthenticationResponse { UserIsValid = false };
                };

                AssertSamsError(await _controller.SignInCallback());
                Assert.That(lookups, Is.EqualTo(new[] { Email }));
                AssertSignedOut();
            }
        }

        private NameValueCollection StartSamsSignIn()
        {
            _settings["USE_SAMS_AUTHENTICATION"] = "true";
            var start = (RedirectToRouteResult)_controller.Index(null, null);
            Assert.That(start.RouteValues["action"], Is.EqualTo("SignIn"));
            Assert.That(start.RouteValues["controller"], Is.EqualTo("Login"));
            var uri = new Uri(((RedirectResult)_controller.SignIn()).Url);
            var query = HttpUtility.ParseQueryString(uri.Query);
            Assert.That(uri.GetLeftPart(UriPartial.Path), Is.EqualTo(Issuer + "/authorize"));
            Assert.That(query["redirect_uri"], Is.EqualTo(CallbackUrl));
            Assert.That(query["response_type"], Is.EqualTo("code"));
            Assert.That(query["state"], Is.Not.Null.And.Not.Empty);
            Assert.That(query["nonce"], Is.Not.Null.And.Not.Empty);
            _context.Request.QueryString["state"] = query["state"];
            _context.Request.QueryString["code"] = Code;
            return query;
        }

        private static JObject Claims(string nonce)
        {
            var now = DateTimeOffset.UtcNow;
            return new JObject
            {
                ["iss"] = Issuer, ["aud"] = ClientId, ["sub"] = "synthetic-subject",
                ["iat"] = now.ToUnixTimeSeconds(), ["exp"] = now.AddMinutes(5).ToUnixTimeSeconds(),
                ["nonce"] = nonce, ["email"] = Email, ["email_verified"] = true
            };
        }

        private void SetToken(RSA trustedKey, JObject claims, RSA signingKey = null)
        {
            var key = trustedKey.ExportParameters(false);
            var header = new JObject { ["alg"] = "RS256", ["kid"] = "fixture" };
            string signingInput = Base64Url(Encoding.UTF8.GetBytes(header.ToString())) + "." +
                Base64Url(Encoding.UTF8.GetBytes(claims.ToString()));
            byte[] signature = (signingKey ?? trustedKey).SignData(
                Encoding.ASCII.GetBytes(signingInput), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            _http.TokenResponse = new JObject { ["id_token"] = signingInput + "." + Base64Url(signature) }.ToString();
            _http.Keys = new JObject
            {
                ["keys"] = new JArray(new JObject
                {
                    ["kty"] = "RSA", ["kid"] = "fixture", ["use"] = "sig", ["alg"] = "RS256",
                    ["n"] = Base64Url(key.Modulus), ["e"] = Base64Url(key.Exponent)
                })
            }.ToString();
        }

        private static string Base64Url(byte[] bytes)
        {
            return Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        }

        private void AssertSamsError(ActionResult result)
        {
            Assert.That(((ViewResult)result).ViewName, Is.EqualTo("Error"));
            Assert.That((string)_controller.ViewData["ErrorName"], Is.EqualTo("Unable to sign in with SAMS."));
        }

        private void AssertSignedIn(ActionResult result, string ticketName, string formId)
        {
            Assert.That(result, Is.TypeOf<RedirectToRouteResult>());
            var redirect = (RedirectToRouteResult)result;
            Assert.That(redirect.RouteValues["controller"], Is.EqualTo("Home"));
            Assert.That(redirect.RouteValues["action"], Is.EqualTo("Index").IgnoreCase);
            Assert.That(redirect.RouteValues["surveyid"], Is.EqualTo(formId));
            Assert.That(_controller.TicketNames, Is.EqualTo(new[] { ticketName }));
            Assert.That(Enter.Common.Security.Cryptography.Decrypt((string)_context.Session["UserId"]), Is.EqualTo("42"));
            Assert.That(_context.Session["UserHighestRole"], Is.EqualTo(_user.UserHighestRole));
            Assert.That(_context.Session["UserEmailAddress"], Is.EqualTo(Email));
            Assert.That(_context.Session["UserFirstName"], Is.EqualTo(_user.FirstName));
            Assert.That(_context.Session["UserLastName"], Is.EqualTo(_user.LastName));
            Assert.That(_context.Session["UGuid"], Is.EqualTo(_user.UGuid));
        }

        private void AssertSignedOut()
        {
            Assert.That(_controller.TicketNames, Is.Empty);
            Assert.That(_context.Session["UserId"], Is.Null);
            Assert.That(_context.Session["UserHighestRole"], Is.Null);
            Assert.That(_context.Session["UGuid"], Is.Null);
        }

        private sealed class TestLoginController : LoginController
        {
            public AuthenticationMode Mode = AuthenticationMode.Forms;
            public string DirectoryEmail;
            public readonly List<string> DirectoryAccounts = new List<string>();
            public readonly List<string> TicketNames = new List<string>();

            public TestLoginController(FakeSurveyFacade facade, NameValueCollection settings, HttpClient client)
                : base(facade, settings, client) { }

            protected override AuthenticationMode GetAuthenticationMode() => Mode;
            protected override string GetDirectoryEmail(string accountName)
            {
                DirectoryAccounts.Add(accountName);
                return DirectoryEmail;
            }
            protected override void IssueAuthCookie(string userName) => TicketNames.Add(userName);
        }

        private sealed class FakeSamsHandler : HttpMessageHandler
        {
            public readonly List<Uri> Requests = new List<Uri>();
            public HttpStatusCode TokenStatus = HttpStatusCode.OK;
            public string TokenResponse;
            public string Keys;
            public NameValueCollection TokenForm;

            protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            {
                Requests.Add(request.RequestUri);
                if (request.RequestUri == TokenUrl && request.Method == HttpMethod.Post)
                {
                    TokenForm = HttpUtility.ParseQueryString(await request.Content.ReadAsStringAsync());
                    return new HttpResponseMessage(TokenStatus) { Content = new StringContent(TokenResponse ?? "") };
                }

                Assert.That(request.RequestUri, Is.EqualTo(JwksUrl));
                Assert.That(request.Method, Is.EqualTo(HttpMethod.Get));
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(Keys) };
            }
        }
    }
}
