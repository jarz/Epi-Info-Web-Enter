using Epi.Web.Enter.Common.Security;
using NUnit.Framework;

namespace Epi.Web.MVC.Test.Security
{
    [TestFixture]
    public class PasswordGeneratorTests
    {
        [Test]
        public void Generated_passwords_exclude_ampersands_that_trigger_request_validation()
        {
            var generator = new PasswordGenerator();

            for (var i = 0; i < 256; i++)
                Assert.That(generator.Generate(), Does.Not.Contain("&"));
        }
    }
}
