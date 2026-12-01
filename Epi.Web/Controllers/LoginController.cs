using Epi.Web.Enter.Common.Constants;
using Epi.Web.Enter.Common.Message;
using Epi.Web.Enter.Common.DTO;
using Epi.Web.MVC.Models;
using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Configuration;
using System.Diagnostics;
using System.DirectoryServices.AccountManagement;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.ServiceModel;
using System.Reflection;
using System.Web.Configuration;
using System.Web.Mvc;
using System.Web.Security;

namespace Epi.Web.MVC.Controllers
{

	public partial class LoginController : Controller
	{
		private readonly Epi.Web.MVC.Facade.ISurveyFacade _isurveyFacade;
		private readonly NameValueCollection _settings;
		private readonly HttpClient _samsHttpClient;
		/// <summary>
		/// Injectinting SurveyTransactionObject through Constructor
		/// </summary>
		/// <param name="iSurveyInfoRepository"></param>

		public LoginController(Epi.Web.MVC.Facade.ISurveyFacade isurveyFacade)
			: this(isurveyFacade, ConfigurationManager.AppSettings, SamsHttpClient)
		{
		}

		internal LoginController(Epi.Web.MVC.Facade.ISurveyFacade isurveyFacade, NameValueCollection settings, HttpClient samsHttpClient)
		{
			_isurveyFacade = isurveyFacade;
			_settings = settings;
			_samsHttpClient = samsHttpClient;
		}

		[HttpGet]
		public ActionResult Index(string responseId, string ReturnUrl)
		{
			if (UseSams)
			{
				return RedirectToAction(nameof(SignIn), "Login");
			}

			string version = Assembly.GetExecutingAssembly().GetName().Version.ToString();
			UserLoginModel UserLoginModel = new Models.UserLoginModel();
			ViewBag.Version = version;

			SetTermOfUse();

			if (_settings["IsDemoMode"] != null)
			{
				Session["IsDemoMode"] = _settings["IsDemoMode"].ToUpper();
			}
			else
			{
				Session["IsDemoMode"] = "null";
			}

			//   //get the responseId
			//   responseId = GetResponseId(ReturnUrl);
			//   //get the surveyId
			//   string SurveyId = _isurveyFacade.GetSurveyAnswerResponse(responseId).SurveyResponseList[0].SurveyId;
			//   //put surveyId in viewbag so can be retrieved in Login/Index.cshtml
			//   ViewBag.SurveyId = SurveyId;

			if (string.Equals(_settings["IsDemoMode"], "true", StringComparison.OrdinalIgnoreCase))
			{
				string UserId = Epi.Web.Enter.Common.Security.Cryptography.Encrypt("1");
				FormsAuthentication.SetAuthCookie("Guest@cdc.gov", false);
				Session["UserId"] = UserId;
				Session["UserHighestRole"] = 3;
				Session["UserFirstName"] = "John";
				Session["UserLastName"] = "Doe";
				Session["UserEmailAddress"] = "Guest@cdc.gov";
				return RedirectToAction(Epi.Web.MVC.Constants.Constant.INDEX, "Home", new { surveyid = "" });
			}

			if (GetAuthenticationMode() != AuthenticationMode.Windows)
			{
				return View("Index", UserLoginModel);
			}
			else
			{
				try
				{
					var identity = HttpContext.User?.Identity;
					if (identity == null || !identity.IsAuthenticated || string.IsNullOrWhiteSpace(identity.Name))
						return View("Index", UserLoginModel);

					var email = GetDirectoryEmail(identity.Name);
					if (string.IsNullOrWhiteSpace(email))
						return View("Index", UserLoginModel);
					// validate user in EWE system
					UserRequest User = new UserRequest();
					User.IsAuthenticated = true;
					User.User.EmailAddress = email;

					UserResponse result = _isurveyFacade.GetUserInfo(User);
					if (result != null && result.User != null && result.User.Count() > 0)
					{
						return CompleteSignIn(identity.Name, result.User[0], "");
					}
					else
					{
						//return View("Index", UserLoginModel);
						ViewBag.ErrorName = "--You are not an authorized user of the system.--";
						return View("Error");
					}
				}
				catch (Exception ex) when (ex is PrincipalException || ex is CommunicationException ||
					ex is TimeoutException || ex is UnauthorizedAccessException)
				{
					Trace.TraceWarning("Windows sign-in failed: {0}.", ex.GetType().Name);
					return View("Index", UserLoginModel);
				}
			}
		}

		protected virtual AuthenticationMode GetAuthenticationMode()
		{
			return ((AuthenticationSection)WebConfigurationManager.GetSection("system.web/authentication")).Mode;
		}

		protected virtual string GetDirectoryEmail(string accountName)
		{
			var parts = accountName.Split('\\');
			if (parts.Length != 2 || parts.Any(string.IsNullOrWhiteSpace))
				return null;

			using (var user = Utility.WindowsAuthentication.GetCurrentUserFromAd(accountName))
				return user?.EmailAddress;
		}

		protected virtual void IssueAuthCookie(string userName)
		{
			FormsAuthentication.SetAuthCookie(userName, false);
		}

		private ActionResult CompleteSignIn(string userName, UserDTO user, string formId)
		{
			string userId = Epi.Web.Enter.Common.Security.Cryptography.Encrypt(user.UserId.ToString());
			IssueAuthCookie(userName);
			Session["UserId"] = userId;
			Session["UserHighestRole"] = user.UserHighestRole;
			Session["UserEmailAddress"] = user.EmailAddress;
			Session["UserFirstName"] = user.FirstName;
			Session["UserLastName"] = user.LastName;
			Session["UGuid"] = user.UGuid;
			return RedirectToAction(Epi.Web.MVC.Constants.Constant.INDEX, "Home", new { surveyid = formId });
		}

		private ActionResult RequirePasswordReset(string userName, UserDTO user)
		{
			var model = new UserResetPasswordModel { UserName = userName, FirstName = user.FirstName, LastName = user.LastName };
			ReadPasswordPolicy(model);
			return ResetPassword(model);
		}

		private void SetTermOfUse()
		{
			if (!string.Equals(_settings["SHOW_TERMS_OF_USE"], "true", StringComparison.OrdinalIgnoreCase))
				return;

			string filepath = Server.MapPath("~\\Content\\Text\\TermOfUse.txt");
			try
			{
				ViewData["TermOfUse"] = System.IO.File.ReadAllText(filepath);
			}
			catch (IOException ex)
			{
				Trace.TraceWarning("Unable to load the terms of use: {0}.", ex.GetType().Name);
				ViewData["TermOfUse"] = string.Empty;
			}
		}


		[HttpPost]

		public ActionResult Index(UserLoginModel Model, string Action, string ReturnUrl)
		{
			return ValidateUser(Model, ReturnUrl);
		}
		/// <summary>
		/// parse and return the responseId from response Url
		/// </summary>
		/// <param name="returnUrl"></param>
		/// <returns></returns>
		private string GetResponseId(string returnUrl)
		{
			string responseId = string.Empty;
			string[] expressions = returnUrl.Split('/');

			foreach (var expression in expressions)
			{
				if (Epi.Web.MVC.Utility.SurveyHelper.IsGuid(expression))
				{

					responseId = expression;
					break;
				}

			}
			return responseId;
		}


		[HttpGet]
		public ActionResult ForgotPassword()
		{
			return View("ForgotPassword");
		}

		//[HttpGet]
		public ActionResult ResetPassword(UserResetPasswordModel model)
		{
			return View("ResetPassword", model);
		}

		[HttpPost]
		public ActionResult ForgotPassword(UserForgotPasswordModel Model, string Action, string ReturnUrl)
		{
			switch (Action.ToUpper())
			{
				case "CANCEL":
					return RedirectToAction(Epi.Web.MVC.Constants.Constant.INDEX, "Login");
				default:
					break;
			}

			if (!ModelState.IsValid)
			{
				var allErrors = ModelState.Values.SelectMany(v => v.Errors);
				List<string> errorMessages = new List<string>();

				string msg = ModelState.First().Value.Errors.First().ErrorMessage.ToString();

				ModelState.AddModelError("", msg);


				return View("ForgotPassword", Model);
			}

			bool success = _isurveyFacade.UpdateUser(new Enter.Common.DTO.UserDTO() { UserName = Model.UserName, Operation = Constant.OperationMode.UpdatePassword });
			if (success)
			{
				return RedirectToAction(Epi.Web.MVC.Constants.Constant.INDEX, "Login");
			}
			else
			{
				UserForgotPasswordModel model = new UserForgotPasswordModel();
				model.UserName = Model.UserName;

				ModelState.AddModelError("UserName", "You may have entered an email address that does not match our records. Please try again.");
				return View("ForgotPassword", model);
			}

		}

		[HttpPost]
		public ActionResult ResetPassword(UserResetPasswordModel Model, string Action, string ReturnUrl)
		{

			switch (Action.ToUpper())
			{
				case "CANCEL":
					return RedirectToAction(Epi.Web.MVC.Constants.Constant.INDEX, "Login");
				default:
					break;
			}

			if (!ModelState.IsValid)
			{
				UserResetPasswordModel model = new UserResetPasswordModel();
				model.UserName = Model.UserName;
				ReadPasswordPolicy(model);
				// ModelState.AddModelError("", "Passwords do not match. Please try again.");
				return View("ResetPassword", model);
			}

			if (!ValidatePassword(Model))
			{

				ModelState.AddModelError("", "Password is not strong enough. Please try again.");
				return View("ResetPassword", Model);
			}

			_isurveyFacade.UpdateUser(new Enter.Common.DTO.UserDTO() { UserName = Model.UserName, PasswordHash = Model.Password, Operation = Constant.OperationMode.UpdatePassword, ResetPassword = true });
			UserLoginModel UserLoginModel = new UserLoginModel();
			UserLoginModel.Password = Model.Password;
			UserLoginModel.UserName = Model.UserName;
			return ValidateUser(UserLoginModel, ReturnUrl);

		}

		private ActionResult ValidateUser(UserLoginModel Model, string ReturnUrl)
		{
			SetTermOfUse();
			int slash = ReturnUrl?.IndexOf('/') ?? -1;
			string formId = slash < 0 ? "" : ReturnUrl.Substring(0, slash);
			Model = Model ?? new UserLoginModel();

			try
			{
				if (!string.IsNullOrWhiteSpace(Model.UserName) && !string.IsNullOrEmpty(Model.Password))
				{
					var result = _isurveyFacade.ValidateUser(Model.UserName, Model.Password);
					if (result != null && result.UserIsValid && result.User != null)
					{
						return result.User.ResetPassword
							? RequirePasswordReset(Model.UserName, result.User)
							: CompleteSignIn(Model.UserName, result.User, formId);
					}
				}
			}
			catch (Exception ex) when (ex is CommunicationException || ex is TimeoutException)
			{
				Trace.TraceWarning("Forms sign-in failed: {0}.", ex.GetType().Name);
			}

			ModelState.AddModelError("", "The email or password you entered is incorrect.");
			Model.ViewValidationSummary = true;
			return View(Model);
		}

		private bool ValidatePassword(UserResetPasswordModel Model)
		{
			//int minLength = Convert.ToInt16(ConfigurationManager.AppSettings["PasswordMinimumLength"]);
			//int maxLength = Convert.ToInt16(ConfigurationManager.AppSettings["PasswordMaximumLength"]);
			//bool useSymbols = Convert.ToBoolean(ConfigurationManager.AppSettings["UseSymbols"]); //= false;
			//bool useNumeric = Convert.ToBoolean(ConfigurationManager.AppSettings["UseNumbers"]); //= false;
			//bool useLowerCase = Convert.ToBoolean(ConfigurationManager.AppSettings["UseLowerCase"]);
			//bool useUpperCase = Convert.ToBoolean(ConfigurationManager.AppSettings["UseUpperCase"]);
			//bool useUserIdInPassword = Convert.ToBoolean(ConfigurationManager.AppSettings["UseUserIdInPassword"]);
			//bool useUserNameInPassword = Convert.ToBoolean(ConfigurationManager.AppSettings["UseUserNameInPassword"]);
			//int numberOfTypesRequiredInPassword = Convert.ToInt16(ConfigurationManager.AppSettings["NumberOfTypesRequiredInPassword"]);

			ReadPasswordPolicy(Model);

			int successCounter = 0;

			if (Model.UseSymbols && HasSymbol(Model.Password))
			{
				successCounter++;
			}

			if (Model.UseUpperCase && HasUpperCase(Model.Password))
			{
				successCounter++;
			}
			if (Model.UseLowerCase && HasLowerCase(Model.Password))
			{
				successCounter++;
			}
			if (Model.UseNumeric && HasNumber(Model.Password))
			{
				successCounter++;
			}

			if (Model.UseUserIdInPassword)
			{
				if (Model.Password.ToString().Contains(Model.UserName.Split('@')[0].ToString()))
				{
					successCounter = 0;
				}

			}

			if (Model.UseUserNameInPassword)
			{
				if (Model.Password.ToString().Contains(Model.FirstName) || Model.Password.ToString().Contains(Model.LastName))
				{
					successCounter = 0;
				}
			}

			if (Model.Password.Length < Model.MinimumLength || Model.Password.Length > Model.MaximumLength)
			{
				return false;
			}

			if (Model.NumberOfTypesRequiredInPassword <= successCounter && successCounter != 0)
			{
				return true;
			}

			return false;
		}

		private bool HasNumber(string password)
		{
			return System.Text.RegularExpressions.Regex.IsMatch(password, @"\d");
		}

		private bool HasUpperCase(string password)
		{
			return System.Text.RegularExpressions.Regex.IsMatch(password, @"[A-Z]");
		}

		private bool HasLowerCase(string password)
		{
			return System.Text.RegularExpressions.Regex.IsMatch(password, @"[a-z]");
		}

		private bool HasSymbol(string password)
		{
			bool result = false;

			result = System.Text.RegularExpressions.Regex.IsMatch(password, @"[" + ConfigurationManager.AppSettings["Symbols"].Replace(" ", "") + "]");

			if (result)//Validates if password has only allowed characters.
			{
				foreach (char character in password.ToCharArray())
				{
					if (Char.IsPunctuation(character))
					{
						if (!System.Text.RegularExpressions.Regex.IsMatch(character.ToString(), @"[" + ConfigurationManager.AppSettings["Symbols"].Replace(" ", "") + "]"))
						{
							return false;
						}
					}
				}
			}

			return result;

		}

		private void ReadPasswordPolicy(UserResetPasswordModel Model)
		{
			Model.MinimumLength = Convert.ToInt16(ConfigurationManager.AppSettings["PasswordMinimumLength"]);
			Model.MaximumLength = Convert.ToInt16(ConfigurationManager.AppSettings["PasswordMaximumLength"]);
			Model.UseSymbols = Convert.ToBoolean(ConfigurationManager.AppSettings["UseSymbols"]); //= false;
			Model.UseNumeric = Convert.ToBoolean(ConfigurationManager.AppSettings["UseNumbers"]); //= false;
			Model.UseLowerCase = Convert.ToBoolean(ConfigurationManager.AppSettings["UseLowerCase"]);
			Model.UseUpperCase = Convert.ToBoolean(ConfigurationManager.AppSettings["UseUpperCase"]);
			Model.UseUserIdInPassword = Convert.ToBoolean(ConfigurationManager.AppSettings["UseUserIdInPassword"]);
			Model.UseUserNameInPassword = Convert.ToBoolean(ConfigurationManager.AppSettings["UseUserNameInPassword"]);
			Model.NumberOfTypesRequiredInPassword = Convert.ToInt16(ConfigurationManager.AppSettings["NumberOfTypesRequiredInPassword"]);
			Model.Symbols = ConfigurationManager.AppSettings["Symbols"];
		}
	}
}
