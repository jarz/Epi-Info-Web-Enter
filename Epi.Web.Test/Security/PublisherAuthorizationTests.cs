using System;
using System.Collections.Generic;
using Epi.Web.BLL;
using Epi.Web.Enter.Common.BusinessObject;
using Epi.Web.Enter.Interfaces.DataInterfaces;
using NUnit.Framework;

namespace Epi.Web.MVC.Test.Security
{
    [TestFixture]
    public class PublisherAuthorizationTests
    {
        [Test]
        public void PublishSurvey_Rejects_NonMember_Without_Persisting()
        {
            var organizationDao = new DenyingOrganizationDao();
            var publisher = new Publisher(null, organizationDao);
            var request = new SurveyInfoBO
            {
                XML = "<Template><Project><View ViewId=\"1\" /></Project></Template>",
                OrganizationKey = Guid.NewGuid(),
                OwnerId = 42
            };

            var result = publisher.PublishSurvey(request);

            Assert.That(organizationDao.MembershipCheckCount, Is.EqualTo(1));
            Assert.That(result.IsPulished, Is.False);
            Assert.That(result.URL, Is.Empty);
            Assert.That(result.StatusText, Is.EqualTo("Organization Key is invalid."));
        }

        private sealed class DenyingOrganizationDao : IOrganizationDao
        {
            public int MembershipCheckCount { get; private set; }

            public bool IsUserExistsInOrganization(string orgKey, int userId)
            {
                MembershipCheckCount++;
                return false;
            }

            public List<OrganizationBO> GetOrganizationKeys(string organizationName) { throw UnexpectedCall(); }
            public List<OrganizationBO> GetOrganizationInfoByOrgKey(string orgKeyEncrypted) { throw UnexpectedCall(); }
            public List<OrganizationBO> GetOrganizationInfo() { throw UnexpectedCall(); }
            public List<OrganizationBO> GetOrganizationNames() { throw UnexpectedCall(); }
            public OrganizationBO GetOrganizationInfoByKey(string key) { throw UnexpectedCall(); }
            public void InsertOrganization(OrganizationBO organization) { throw UnexpectedCall(); }
            public bool UpdateOrganization(OrganizationBO organization) { throw UnexpectedCall(); }
            public void DeleteOrganization(OrganizationBO organization) { throw UnexpectedCall(); }
            public List<OrganizationBO> GetOrganizationInfoByUserId(int userId, int userRole) { throw UnexpectedCall(); }
            public List<OrganizationBO> GetOrganizationsByUserId(int userId) { throw UnexpectedCall(); }
            public List<OrganizationBO> GetOrganizationInfoForAdmin(int userId, int userRole) { throw UnexpectedCall(); }
            public bool InsertOrganization(OrganizationBO organization, UserBO user) { throw UnexpectedCall(); }
            public UserBO GetUserByEmail(UserBO user) { throw UnexpectedCall(); }
            public bool InsertOrganization(OrganizationBO organization, int userId, int roleId) { throw UnexpectedCall(); }
            public OrganizationBO GetOrganizationByOrgId(int organizationId) { throw UnexpectedCall(); }

            private static NotSupportedException UnexpectedCall()
            {
                return new NotSupportedException("Unexpected organization DAO call.");
            }
        }
    }
}
