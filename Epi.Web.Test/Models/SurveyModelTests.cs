using System.Globalization;
using System.Threading;
using Epi.Web.MVC.Models;
using NUnit.Framework;

namespace Epi.Web.MVC.Test.Models
{
    [TestFixture]
    public class SurveyModelTests
    {
        [Test]
        public void Constructor_Uses_Current_Culture_Short_Date_Pattern_With_Two_Digit_Year()
        {
            CultureInfo original = Thread.CurrentThread.CurrentCulture;
            Thread.CurrentThread.CurrentCulture = new CultureInfo("en-US");
            try
            {
                var model = new SurveyModel();
                Assert.That(model.CurrentCultureDateFormat, Is.EqualTo("M/d/yy"));
            }
            finally
            {
                Thread.CurrentThread.CurrentCulture = original;
            }
        }
    }
}
