using System;
using System.Configuration;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Security;
using System.Reflection;
using System.Security.Cryptography.X509Certificates;
using System.ServiceModel;
using System.Web;
using System.Web.Mvc;
using System.Web.Routing;
using System.Web.Security;
using Epi.Web.MVC;

#if WEB_ENTER
using DataService = Epi.Web.MVC.DataServiceClient.IEWEDataService;
using IntegratedService = Epi.Web.WCF.SurveyService.IEWEDataService;
#else
using DataService = Epi.Web.MVC.DataServiceClient.IDataService;
using IntegratedService = Epi.Web.WCF.SurveyService.IDataService;
#endif

namespace SyntheticWebProbe
{
    public class ProbeApplication : HttpApplication
    {
        // Upstream controllers swallow some exceptions; keep recent first-chance faults for diagnostics.
        internal static readonly System.Collections.Concurrent.ConcurrentQueue<string> RecentExceptions =
            new System.Collections.Concurrent.ConcurrentQueue<string>();

        protected void Application_Start()
        {
            AppDomain.CurrentDomain.FirstChanceException += (sender, args) =>
            {
                if (args.Exception is Microsoft.CSharp.RuntimeBinder.RuntimeBinderException || args.Exception is HttpException) return;
                var site = args.Exception.TargetSite;
                var inner = args.Exception.InnerException;
                RecentExceptions.Enqueue(DateTime.UtcNow.ToString("o") + " " + args.Exception.GetType().FullName + ": " +
                    args.Exception.Message + " @ " + (site == null ? "?" : (site.DeclaringType == null ? "" : site.DeclaringType.FullName) + "." + site.Name) +
                    (inner == null ? "" : " | inner " + inner.GetType().FullName + ": " + inner.Message));
                string discarded;
                while (RecentExceptions.Count > 40 && RecentExceptions.TryDequeue(out discarded)) { }
            };
            foreach (var assembly in new[]
            {
                new { Name = "System.Web.Http", Setting = "SyntheticWebApiVersion" },
                new { Name = "System.Web.Http.WebHost", Setting = "SyntheticWebApiHostVersion" },
                new { Name = "System.Net.Http.Formatting", Setting = "SyntheticHttpFormattingVersion" }
            })
            {
                Assembly loaded = Assembly.Load(assembly.Name +
                    ", Version=4.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35");
                if (loaded.GetName().Version.ToString() != ConfigurationManager.AppSettings[assembly.Setting])
                    throw new InvalidOperationException("The synthetic MVC host resolved an unexpected version of " + assembly.Name + ".");
            }
#if WEB_ENTER
            foreach (var legacy in new[]
            {
                new { Name = "System.Web.Mvc", Version = new Version(4, 0, 0, 0) },
                new { Name = "System.Web.WebPages", Version = new Version(2, 0, 0, 0) },
                new { Name = "System.Web.Helpers", Version = new Version(2, 0, 0, 0) }
            })
            {
                var packaged = AssemblyName.GetAssemblyName(Path.Combine(HttpRuntime.BinDirectory, legacy.Name + ".dll"));
                if (packaged.Version == legacy.Version) continue;
                var request = new AssemblyName(packaged.FullName) { Version = legacy.Version };
                if (Assembly.Load(request).GetName().Version != packaged.Version)
                    throw new InvalidOperationException("Legacy reference " + request + " did not bind to " + packaged + ".");
            }
#endif

            string thumbprint = ConfigurationManager.AppSettings["SyntheticCertificateThumbprint"];
            int port = int.Parse(ConfigurationManager.AppSettings["SyntheticHttpsPort"]);
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            ServicePointManager.ServerCertificateValidationCallback =
                delegate(object sender, X509Certificate certificate, X509Chain chain, SslPolicyErrors errors)
                {
                    var request = sender as HttpWebRequest;
                    return request != null && request.RequestUri.Host == "localhost" &&
                        request.RequestUri.Port == port && certificate != null &&
                        string.Equals(certificate.GetCertHashString(), thumbprint, StringComparison.OrdinalIgnoreCase);
                };
            typeof(MvcApplication).GetMethod("Application_Start", BindingFlags.Instance | BindingFlags.NonPublic)
                .Invoke(new MvcApplication(), null);
            RouteTable.Routes.MapRoute(
                "SyntheticWcfProbe", "SyntheticWcfProbe/{action}",
                new { controller = "SyntheticWcfProbe", action = "Check" },
                new[] { "SyntheticWebProbe" });
#if !WEB_ENTER
            RouteTable.Routes.MapRoute(
                "SyntheticHome", "SyntheticHome",
                new { controller = "Home", action = "Default" },
                new[] { "Epi.Web.MVC.Controllers" });
#endif
        }

        protected void Application_Error()
        {
            Exception error = Server.GetLastError();
            string detail = error.ToString();
#if WEB_ENTER
            for (Exception current = error; current != null; current = current.InnerException)
            {
                var fault = current as FaultException<Epi.Web.Enter.Common.Exception.CustomFaultException>;
                if (fault == null || fault.Detail == null) continue;
                detail = "WCF fault: " + fault.Detail.CustomMessage + " | " + fault.Detail.Source + " | " + fault.Detail.StackTrace + " || " + detail;
                break;
            }
#endif
            Response.StatusCode = 500;
            Response.ContentType = "text/html";
            Response.Write("<title>" + HttpUtility.HtmlEncode(detail) + "</title>");
            Server.ClearError();
        }
    }

    public sealed class SyntheticWcfProbeController : Controller
    {
#if WEB_ENTER
        [Authorize]
        public ActionResult SignInSession()
        {
            return Json(new
            {
                name = User.Identity.Name,
                email = Session["UserEmailAddress"],
                hasUserId = Session["UserId"] is string
            }, JsonRequestBehavior.AllowGet);
        }

        [Authorize]
        public ActionResult Organizations()
        {
            var request = new Epi.Web.Enter.Common.Message.OrganizationRequest
            {
                UserId = Epi.Web.MVC.Utility.SurveyHelper.GetDecryptUserId(Session["UserId"].ToString())
            };
            try
            {
                var facade = DependencyResolver.Current.GetService<Epi.Web.MVC.Facade.ISurveyFacade>();
                var response = facade.GetOrganizationsByUserId(request);
                return Json(new
                {
                    userId = request.UserId,
                    organizations = response.OrganizationList.Count
                }, JsonRequestBehavior.AllowGet);
            }
            catch (FaultException<Epi.Web.Enter.Common.Exception.CustomFaultException> error)
            {
                return Json(new
                {
                    userId = request.UserId,
                    error = error.Detail.CustomMessage,
                    stack = error.Detail.StackTrace
                }, JsonRequestBehavior.AllowGet);
            }
        }

        [Authorize]
        public ActionResult SurveyAnswer(string responseId, string surveyId)
        {
            var facade = DependencyResolver.Current.GetService<Epi.Web.MVC.Facade.ISurveyFacade>();
            int userId = Epi.Web.MVC.Utility.SurveyHelper.GetDecryptUserId(Session["UserId"].ToString());
            try
            {
                var responses = facade.GetSurveyAnswerResponse(responseId, surveyId, userId).SurveyResponseList;
                return Json(new
                {
                    count = responses.Count,
                    responses = responses.Select(response => new { response.ResponseId, response.SurveyId, response.ViewId, response.RelateParentId })
                }, JsonRequestBehavior.AllowGet);
            }
            catch (FaultException<Epi.Web.Enter.Common.Exception.CustomFaultException> error)
            {
                return Json(new { error = error.Detail.CustomMessage, source = error.Detail.Source, stack = error.Detail.StackTrace },
                    JsonRequestBehavior.AllowGet);
            }
        }

        public ActionResult Exceptions()
        {
            return Json(ProbeApplication.RecentExceptions.ToArray(), JsonRequestBehavior.AllowGet);
        }

        [Authorize]
        public ActionResult Report(string reportId)
        {
            var facade = DependencyResolver.Current.GetService<Epi.Web.MVC.Facade.ISurveyFacade>();
            var request = new Epi.Web.Enter.Common.Message.PublishReportRequest();
            request.ReportInfo.ReportId = reportId;
            try
            {
                var reports = facade.GetSurveyReport(request).Reports;
                return Json(new { count = reports.Count, gadgets = reports.Select(report => report.Gadgets.Count) },
                    JsonRequestBehavior.AllowGet);
            }
            catch (FaultException<Epi.Web.Enter.Common.Exception.CustomFaultException> error)
            {
                return Json(new { error = error.Detail.CustomMessage, source = error.Detail.Source, stack = error.Detail.StackTrace },
                    JsonRequestBehavior.AllowGet);
            }
            catch (Exception error)
            {
                return Json(new { error = error.ToString() }, JsonRequestBehavior.AllowGet);
            }
        }

        [Authorize]
        public ActionResult Forms()
        {
            var request = new Epi.Web.Enter.Common.Message.FormsInfoRequest();
            request.Criteria.UserId = Epi.Web.MVC.Utility.SurveyHelper.GetDecryptUserId(Session["UserId"].ToString());
            request.Criteria.CurrentOrgId = int.Parse(Session["SelectedOrgId"].ToString());
            var facade = DependencyResolver.Current.GetService<Epi.Web.MVC.Facade.ISurveyFacade>();
            var forms = facade.GetFormsInfoModelList(request);
            var diagnostics = new System.Collections.Generic.List<object>();
            if (forms.Count > 0)
            {
                var settingsRequest = new Epi.Web.Enter.Common.Message.FormSettingRequest();
                settingsRequest.FormInfo.FormId = forms[0].FormId;
                settingsRequest.FormInfo.UserId = request.Criteria.UserId;
                settingsRequest.CurrentOrgId = request.Criteria.CurrentOrgId;
                settingsRequest.FormInfoOnly = true;
                Epi.Web.Enter.Common.Message.FormSettingResponse settings = null;
                try
                {
                    settings = facade.GetFormSettings(settingsRequest);
                    diagnostics.Add(new { step = "form settings", count = settings.FormSetting.ColumnNameList.Count });
                }
                catch (FaultException<Epi.Web.Enter.Common.Exception.CustomFaultException> error)
                {
                    diagnostics.Add(new { step = "form settings", error = error.Detail.CustomMessage, stack = error.Detail.StackTrace });
                }
                try
                {
                    var userRequest = new Epi.Web.Enter.Common.Message.UserRequest();
                    userRequest.User.UserId = request.Criteria.UserId;
                    userRequest.Organization.OrganizationId = request.Criteria.CurrentOrgId;
                    diagnostics.Add(new { step = "user role", count = facade.GetUserInfo(userRequest).User.Count });
                }
                catch (FaultException<Epi.Web.Enter.Common.Exception.CustomFaultException> error)
                {
                    diagnostics.Add(new { step = "user role", error = error.Detail.CustomMessage, stack = error.Detail.StackTrace });
                }
                if (settings != null)
                {
                    var responseRequest = new Epi.Web.Enter.Common.Message.SurveyAnswerRequest();
                    responseRequest.Criteria.SurveyId = forms[0].FormId;
                    responseRequest.Criteria.PageNumber = 1;
                    responseRequest.Criteria.UserId = request.Criteria.UserId;
                    responseRequest.Criteria.IsSqlProject = settings.FormInfo.IsSQLProject;
                    responseRequest.Criteria.IsShareable = settings.FormInfo.IsShareable;
                    responseRequest.Criteria.UserOrganizationId = request.Criteria.CurrentOrgId;
                    try
                    {
                        diagnostics.Add(new { step = "response list", count = facade.GetFormResponseList(responseRequest).SurveyResponseList.Count });
                    }
                    catch (FaultException<Epi.Web.Enter.Common.Exception.CustomFaultException> error)
                    {
                        diagnostics.Add(new { step = "response list", error = error.Detail.CustomMessage, stack = error.Detail.StackTrace });
                    }
                }
            }
            return Json(new
            {
                userId = request.Criteria.UserId,
                organizationId = request.Criteria.CurrentOrgId,
                forms = forms.Select(form => new { form.FormId, form.FormName, form.UserId, form.OrganizationId }),
                diagnostics
            }, JsonRequestBehavior.AllowGet);
        }
#endif

        public ActionResult Check(string surveyId, string responseId)
        {
            if (Bootstrapper.IsIntegrated)
            {
                var integrated = DependencyResolver.Current.GetService<IntegratedService>();
                if (integrated == null) throw new InvalidOperationException("The integrated data service was not resolved.");
                return Json(new
                {
                    mode = "integrated",
                    present = integrated.HasResponse(surveyId, responseId),
                    missing = integrated.HasResponse(surveyId, Guid.NewGuid().ToString())
                }, JsonRequestBehavior.AllowGet);
            }
            var service = DependencyResolver.Current.GetService<DataService>();
            if (service == null) throw new InvalidOperationException("The configured data service was not resolved.");
            try
            {
                bool present = service.HasResponse(surveyId, responseId);
                bool missing = service.HasResponse(surveyId, Guid.NewGuid().ToString());
                return Json(new { mode = "external", present, missing }, JsonRequestBehavior.AllowGet);
            }
            finally
            {
                var channel = service as ICommunicationObject;
                if (channel != null) channel.Abort();
            }
        }

#if !WEB_ENTER
        public ActionResult SurveyInfo(string surveyId)
        {
            var facade = DependencyResolver.Current.GetService<Epi.Web.MVC.Facade.ISurveyFacade>();
            if (facade == null) throw new InvalidOperationException("The survey facade was not resolved.");
            var survey = facade.GetSurveyInfoModel(surveyId);
            return Json(new
            {
                surveyName = survey.SurveyName,
                startDate = survey.StartDate.ToString("o"),
                closingDate = survey.ClosingDate.ToString("o"),
                active = survey.ClosingDate >= DateTime.Now && survey.StartDate <= DateTime.Now
            }, JsonRequestBehavior.AllowGet);
        }

        [HttpPost]
        public ActionResult ManagerSignIn()
        {
            string key = ConfigurationManager.AppSettings["SyntheticManagerKey"];
            if (!Request.IsLocal || string.IsNullOrEmpty(key) ||
                !string.Equals(key, Request.Headers["X-Synthetic-Manager-Key"], StringComparison.Ordinal))
                return new HttpStatusCodeResult(HttpStatusCode.Forbidden);

            FormsAuthentication.SetAuthCookie("synthetic-manager@example.test", false, Request.ApplicationPath);
            return new HttpStatusCodeResult(HttpStatusCode.NoContent);
        }
#endif
    }

}
