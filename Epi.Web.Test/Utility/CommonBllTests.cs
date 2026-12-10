using System.Collections.Generic;
using Epi.Web.BLL;
using Epi.Web.Enter.Common.BusinessObject;
using NUnit.Framework;

namespace Epi.Web.MVC.Test.Utility
{
    [TestFixture]
    public class CommonBllTests
    {
        [Test]
        public void GetSurveySize_For_Response_Rows_Uses_Hierarchy_Size_For_Page_Calculation()
        {
            var rows = new List<SurveyResponseBO>
            {
                new SurveyResponseBO
                {
                    ResponseHierarchyIds = new List<SurveyResponseBO>
                    {
                        new SurveyResponseBO { TemplateXMLSize = 100 },
                        new SurveyResponseBO { TemplateXMLSize = 100 }
                    }
                },
                new SurveyResponseBO
                {
                    ResponseHierarchyIds = new List<SurveyResponseBO>
                    {
                        new SurveyResponseBO { TemplateXMLSize = 200 }
                    }
                }
            };

            PageInfoBO page = Epi.Web.BLL.Common.GetSurveySize(rows, 50, 1000);

            Assert.That(page.PageSize, Is.EqualTo(3));
            Assert.That(page.NumberOfPages, Is.EqualTo(1));
        }

        [Test]
        public void GetSurveySize_For_Form_Rows_Uses_Template_Size_For_Page_Calculation()
        {
            var rows = new List<SurveyInfoBO>
            {
                new SurveyInfoBO { TemplateXMLSize = 120 },
                new SurveyInfoBO { TemplateXMLSize = 180 }
            };

            PageInfoBO page = Epi.Web.BLL.Common.GetSurveySize(rows, 50, 600);

            Assert.That(page.PageSize, Is.EqualTo(2));
            Assert.That(page.NumberOfPages, Is.EqualTo(1));
        }
    }
}
