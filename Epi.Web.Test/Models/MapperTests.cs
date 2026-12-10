using Epi.Web.Enter.Common.DTO;
using Epi.Web.MVC.Models;
using NUnit.Framework;

namespace Epi.Web.MVC.Test.Models
{
    [TestFixture]
    public class MapperTests
    {
        [Test]
        public void ToFormInfoModel_Maps_All_FormInfo_Flags()
        {
            var dto = new FormInfoDTO
            {
                FormId = "form-1",
                FormName = "Kitchen Sink",
                FormNumber = "12",
                IsDraftMode = true,
                IsSQLProject = true,
                IsOwner = true,
                IsShareable = true,
                IsShared = false,
                DataAccessRuleId = true,
                EwavLiteToggleSwitch = true,
                OrganizationId = 9,
                OrganizationName = "Org",
                OwnerFName = "First",
                OwnerLName = "Last",
                UserId = 77
            };

            FormInfoModel model = dto.ToFormInfoModel();

            Assert.That(model.FormId, Is.EqualTo(dto.FormId));
            Assert.That(model.FormName, Is.EqualTo(dto.FormName));
            Assert.That(model.FormNumber, Is.EqualTo(dto.FormNumber));
            Assert.That(model.IsDraftMode, Is.True);
            Assert.That(model.IsSQLProject, Is.True);
            Assert.That(model.IsOwner, Is.True);
            Assert.That(model.IsShareable, Is.True);
            Assert.That(model.IsShared, Is.False);
            Assert.That(model.DataAccessRuleId, Is.True);
            Assert.That(model.EwavLiteToggleSwitch, Is.True);
            Assert.That(model.OrganizationId, Is.EqualTo(dto.OrganizationId));
            Assert.That(model.OrganizationName, Is.EqualTo(dto.OrganizationName));
            Assert.That(model.OwnerFName, Is.EqualTo(dto.OwnerFName));
            Assert.That(model.OwnerLName, Is.EqualTo(dto.OwnerLName));
            Assert.That(model.UserId, Is.EqualTo(dto.UserId));
        }
    }
}
