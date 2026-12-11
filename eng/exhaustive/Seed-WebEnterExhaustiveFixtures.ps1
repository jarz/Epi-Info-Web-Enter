[CmdletBinding()]
param(
    [Parameter(Mandatory)][pscustomobject]$Environment
)

# Seeds the exhaustive-suite fixtures into the synthetic database that Invoke-WebHostedWcfProbe.ps1 created.
# Runs inside the harness process, so Epi.Web.Enter.Common.dll is already loaded. Fixture GUIDs are stable because
# the UI sorts and displays them; random IDs made otherwise identical baseline/current screenshots differ.
$ErrorActionPreference = 'Stop'

function Invoke-FixtureSql([string]$sql, [hashtable]$parameters = @{}) {
    $connection = New-Object System.Data.SqlClient.SqlConnection $Environment.AdoConnectionString
    try {
        $connection.Open()
        $command = $connection.CreateCommand()
        $command.CommandText = $sql
        foreach ($key in $parameters.Keys) {
            $value = $parameters[$key]
            if ($value -is [xml]) {
                $parameter = $command.Parameters.Add($key, [System.Data.SqlDbType]::Xml)
                $parameter.Value = $value.OuterXml
            } elseif ($null -eq $value) {
                [void]$command.Parameters.AddWithValue($key, [DBNull]::Value)
            } else {
                [void]$command.Parameters.AddWithValue($key, $value)
            }
        }
        $result = $command.ExecuteScalar()
        if ($result -is [DBNull]) { return $null }
        return $result
    }
    finally { $connection.Dispose() }
}

$baseAttributes = [ordered]@{
    SourceFieldId = ''; HasTabStop = 'True'; IsExclusiveTable = 'False'; Sort = 'False'
    TextColumnName = ''; CodeColumnName = ''; SourceTableName = ''; List = ''; RelatedViewId = ''
    ShouldReturnToParent = 'False'; RelateCondition = ''; Upper = ''; Lower = ''; ShowTextOnRight = 'False'
    MaxLength = '0'; Pattern = ''; ShouldRetainImageSize = 'False'; IsReadOnly = 'False'; IsRequired = 'False'
    ShouldRepeatLast = 'False'; PromptScriptName = ''; ControlFontStyle = 'Regular'; ControlFontSize = '10.25'
    ControlFontFamily = 'Arial'; PromptFontStyle = 'Regular'; PromptFontSize = '8.25'; PromptFontFamily = 'Verdana'
    ControlScriptName = ''; ControlWidthPercentage = '0.3'; ControlHeightPercentage = '0.0223735408560311'
    PageAfterCheckCode = ''; PageBeforeCheckCode = ''; ControlBeforeCheckCode = ''; ControlAfterCheckCode = ''
}

$script:fieldId = 100
$script:fixtureGuidCounter = 1000
function New-ExhaustiveFixtureGuid {
    $script:fixtureGuidCounter++
    return [guid]::Parse(('00000000-0000-4000-8000-{0:D12}' -f $script:fixtureGuidCounter))
}

function New-TemplateDocument([string]$viewName, [int]$viewId, [bool]$related, [string]$checkCode, [object[]]$pages) {
    $document = New-Object System.Xml.XmlDocument
    $templateNode = $document.AppendChild($document.CreateElement('Template'))
    $project = $templateNode.AppendChild($document.CreateElement('Project'))
    $view = $project.AppendChild($document.CreateElement('View'))
    foreach ($pair in @(
        @('LabelAlign', 'Vertical'), @('Orientation', 'Portrait'), @('Height', '1028'), @('Width', '768'),
        @('CheckCode', $checkCode), @('IsRelatedView', $(if ($related) { 'True' } else { 'False' })),
        @('Name', $viewName), @('ViewId', [string]$viewId)
    )) { $view.SetAttribute($pair[0], $pair[1]) }
    $position = 0
    foreach ($pageSpec in $pages) {
        $pageId = $viewId * 10 + $position + 1
        $page = $view.AppendChild($document.CreateElement('Page'))
        foreach ($pair in @(@('Name', $pageSpec.Name), @('ViewId', [string]$viewId), @('BackgroundId', '0'),
            @('Position', [string]$position), @('PageId', [string]$pageId))) { $page.SetAttribute($pair[0], $pair[1]) }
        $tab = 0
        foreach ($fieldSpec in $pageSpec.Fields) {
            $script:fieldId++
            $field = $page.AppendChild($document.CreateElement('Field'))
            $field.SetAttribute('Name', $fieldSpec.Name)
            # Field Position is the zero-based page index, not the on-page order.
            $field.SetAttribute('Position', [string]$position)
            $field.SetAttribute('PageId', [string]$pageId)
            $field.SetAttribute('TabIndex', [string]$tab)
            foreach ($key in $baseAttributes.Keys) { $field.SetAttribute($key, $baseAttributes[$key]) }
            $field.SetAttribute('PromptText', $fieldSpec.Prompt)
            $field.SetAttribute('PromptLeftPositionPercentage', '0.05')
            $field.SetAttribute('PromptTopPositionPercentage', [string](0.02 + 0.075 * $tab))
            $field.SetAttribute('ControlLeftPositionPercentage', '0.35')
            $field.SetAttribute('ControlTopPositionPercentage', [string](0.02 + 0.075 * $tab))
            $field.SetAttribute('PageName', $pageSpec.Name)
            $field.SetAttribute('FieldTypeId', [string]$fieldSpec.Type)
            $field.SetAttribute('UniqueId', (New-ExhaustiveFixtureGuid).ToString())
            $field.SetAttribute('FieldId', [string]$script:fieldId)
            if ($fieldSpec.Extra) { foreach ($key in $fieldSpec.Extra.Keys) { $field.SetAttribute($key, $fieldSpec.Extra[$key]) } }
            $tab++
        }
        $position++
    }
    return $document
}

function F([string]$name, [int]$type, [string]$prompt, [hashtable]$extra = $null) {
    [pscustomobject]@{ Name = $name; Type = $type; Prompt = $prompt; Extra = $extra }
}

$checkCode = @'
Field NumberField
  After
    IF NumberField > 50 THEN
      ASSIGN CheckResult = "big"
      HIDE MultiField
    ELSE
      ASSIGN CheckResult = "small"
      UNHIDE MultiField
    END-IF
  End-After
End-Field
Field CheckField
  Click
    IF CheckField = (+) THEN
      DISABLE YesNoField
    ELSE
      ENABLE YesNoField
    END-IF
  End-Click
End-Field
Field TextField
  After
    IF TextField = "require" THEN
      SET-REQUIRED MultiField
    ELSE
      SET-NOT-REQUIRED MultiField
    END-IF
  End-After
End-Field
Page Choices
  Before
    HIGHLIGHT RadioField
  End-Before
End-Page
'@

$kitchenSink = New-TemplateDocument 'ExhaustiveKitchenSink' 1 $false $checkCode @(
    [pscustomobject]@{ Name = 'Basics'; Fields = @(
        (F 'BasicsTitle' 2 'Kitchen sink basics'),
        (F 'TextField' 1 'Text field' @{ MaxLength = '20' }),
        (F 'RequiredText' 1 'Required text' @{ IsRequired = 'True' }),
        (F 'ReadOnlyText' 1 'Read-only text' @{ IsReadOnly = 'True' }),
        (F 'MultiField' 4 'Multiline field' @{ ControlHeightPercentage = '0.06' }),
        (F 'NumberField' 5 'Number field' @{ Lower = '0'; Upper = '100' }),
        (F 'DateField' 7 'Date field'),
        (F 'TimeField' 8 'Time field'),
        (F 'CheckField' 10 'Check field'),
        (F 'YesNoField' 11 'Yes/no field'),
        (F 'CheckResult' 1 'Check code result')
    ) },
    [pscustomobject]@{ Name = 'Choices'; Fields = @(
        (F 'RadioField' 12 'Radio field' @{ List = 'Alpha,Beta,Gamma||0:0,0.03:0,0.06:0'; ControlHeightPercentage = '0.1' }),
        (F 'LegalField' 17 'Legal values field' @{ SourceTableName = 'ExLegal'; TextColumnName = 'ExLegal' }),
        (F 'CodesField' 18 'Codes field' @{ SourceTableName = 'ExCodes'; TextColumnName = 'ExCodes' }),
        (F 'CodesBigField' 18 'Large codes field' @{ SourceTableName = 'codesbigfield'; TextColumnName = 'codesbigfield' }),
        (F 'CodesBigLabel' 1 'Linked code label'),
        (F 'CommentField' 19 'Comment legal field' @{ SourceTableName = 'ExComment'; TextColumnName = 'ExComment' }),
        (F 'GroupField' 21 'Group box' @{ ControlHeightPercentage = '0.05' })
    ) },
    [pscustomobject]@{ Name = 'Relate'; Fields = @(
        (F 'ChildButton' 20 'Exhaustive child records' @{ RelatedViewId = '2' }),
        (F 'Notes' 1 'Notes')
    ) }
)
$child = New-TemplateDocument 'ExhaustiveChild' 2 $true '' @(
    [pscustomobject]@{ Name = 'Child page'; Fields = @(
        (F 'ChildText' 1 'Child text'),
        (F 'ChildDate' 7 'Child date'),
        (F 'GrandchildButton' 20 'Grandchild records' @{ RelatedViewId = '3' })
    ) }
)
$grandchild = New-TemplateDocument 'ExhaustiveGrandchild' 3 $true '' @(
    [pscustomobject]@{ Name = 'Grandchild page'; Fields = @((F 'GrandText' 1 'Grandchild text')) }
)
$closed = New-TemplateDocument 'ExhaustiveClosed' 1 $false '' @(
    [pscustomobject]@{ Name = 'Closed page'; Fields = @((F 'ClosedText' 1 'Closed text')) }
)

$kitchenSinkId = New-ExhaustiveFixtureGuid
$childId = New-ExhaustiveFixtureGuid
$grandchildId = New-ExhaustiveFixtureGuid
$closedId = New-ExhaustiveFixtureGuid
$insertForm = @'
INSERT dbo.SurveyMetaData
    (SurveyId, SurveyTypeId, StartDate, ClosingDate, SurveyName, TemplateXML, UserPublishKey, TemplateXMLSize, OrganizationId,
     ParentId, ViewId, OwnerId, IsSQLProject, IsShareable, DataAccessRuleId, IsDraftMode)
SELECT @id, SurveyTypeId, DATEADD(day, -1, GETDATE()), DATEADD(day, @closingDays, GETDATE()), @name, @template, NEWID(),
       DATALENGTH(@template), OrganizationId, @parentId, @viewId, OwnerId, 0, 1, 1, @draft
FROM dbo.SurveyMetaData WHERE SurveyId = @sourceId;
'@
foreach ($form in @(
    @{ Id = $kitchenSinkId; Name = 'Exhaustive kitchen sink'; Template = $kitchenSink; Parent = $null; View = 1; Closing = 365; Draft = $false },
    @{ Id = $childId; Name = 'Exhaustive child'; Template = $child; Parent = $kitchenSinkId; View = 2; Closing = 365; Draft = $false },
    @{ Id = $grandchildId; Name = 'Exhaustive grandchild'; Template = $grandchild; Parent = $childId; View = 3; Closing = 365; Draft = $false },
    @{ Id = $closedId; Name = 'Exhaustive closed survey'; Template = $closed; Parent = $null; View = 1; Closing = -1; Draft = $true }
)) {
    Invoke-FixtureSql $insertForm @{
        '@id' = $form.Id; '@name' = $form.Name; '@template' = $form.Template; '@parentId' = $form.Parent
        '@viewId' = $form.View; '@closingDays' = $form.Closing; '@draft' = $form.Draft; '@sourceId' = [guid]$Environment.SurveyId
    } | Out-Null
}

# A codes table is keyed by the codes field name and carries one attribute per linked field; picking a code calls
# Survey/GetCodesValue, which copies the linked values into the matching fields.
$bigItems = (1..250 | ForEach-Object { '<Item codesbigfield="Code {0:D3}" codesbiglabel="Label {0:D3}"/>' -f $_ }) -join ''
foreach ($table in @(
    @('ExLegal', '<SourceTable TableName="ExLegal"><Item ExLegal="Legal one"/><Item ExLegal="Legal two"/><Item ExLegal="Legal &amp; three"/></SourceTable>'),
    @('ExCodes', '<SourceTable TableName="ExCodes"><Item ExCodes="Code A"/><Item ExCodes="Code B"/></SourceTable>'),
    @('codesbigfield', "<SourceTable TableName=`"codesbigfield`">$bigItems</SourceTable>"),
    @('ExComment', '<SourceTable TableName="ExComment"><Item ExComment="1-First comment"/><Item ExComment="2-Second comment"/></SourceTable>')
)) {
    Invoke-FixtureSql 'INSERT dbo.SourceTables (SourceTableName, FormId, SourceTableXml) VALUES (@name, @form, @xml);' @{
        '@name' = $table[0]; '@form' = $kitchenSinkId; '@xml' = $table[1]
    } | Out-Null
}

# Published forms always carry list columns; ConvertXMLToModel reads Columns[0] unconditionally.
Invoke-FixtureSql @'
INSERT dbo.ResponseDisplaySettings (FormId, ColumnName, SortOrder)
VALUES (@form, 'TextField', 1), (@form, 'NumberField', 2), (@form, 'DateField', 3), (@closed, 'ClosedText', 1),
       (@child, 'ChildText', 1), (@child, 'ChildDate', 2), (@grandchild, 'GrandText', 1);
IF NOT EXISTS (SELECT 1 FROM dbo.Role WHERE RoleValue = 3)
    INSERT dbo.Role (RoleValue, RoleDescription) VALUES (3, 'Synthetic super administrator');
-- Production databases ship these rules (meanings from EntitySurveyResponseDao); the settings dialog posts one of them.
IF NOT EXISTS (SELECT 1 FROM dbo.DataAccessRules)
    INSERT dbo.DataAccessRules (RuleId, RuleName, RuleDescription) VALUES
        (1, 'Organization', 'Organization users can only access the data of their organization.'),
        (2, 'Host organization', 'All users in the host organization can access the data of all organizations.'),
        (3, 'All organizations', 'All users of all organizations can access all data.');
'@ @{ '@form' = $kitchenSinkId; '@closed' = $closedId; '@child' = $childId; '@grandchild' = $grandchildId } | Out-Null

$hasher = New-Object Epi.Web.Enter.Common.Security.PasswordHasher $Environment.PasswordSalt
$users = [ordered]@{}
foreach ($spec in @(@('analyst', 'analyst-probe@example.test', 1), @('superadmin', 'superadmin-probe@example.test', 3),
        @('forgot', 'forgot-probe@example.test', 1))) {
    $password = 'Ex!' + [guid]::NewGuid().ToString('N') + 'Aa1'
    $hash = $hasher.HashPassword($hasher.CreateSalt($spec[1]), $password)
    Invoke-FixtureSql @'
INSERT dbo.[User] (UserName, FirstName, LastName, PasswordHash, ResetPassword, EmailAddress, PhoneNumber, UGuid)
VALUES (@name, 'Synthetic', @last, @hash, 0, @name, '', NEWID());
DECLARE @user int = SCOPE_IDENTITY();
INSERT dbo.UserOrganization (UserID, OrganizationID, RoleId, Active)
SELECT @user, OrganizationId, (SELECT RoleId FROM dbo.Role WHERE RoleValue = @role), 1 FROM dbo.SurveyMetaData WHERE SurveyId = @survey;
IF @assign IS NOT NULL INSERT dbo.SurveyMetaDataUser (FormId, UserId) VALUES (@assign, @user);
'@ @{
        '@name' = $spec[1]; '@last' = $spec[0]; '@hash' = $hash; '@role' = $spec[2]; '@survey' = [guid]$Environment.SurveyId
        '@assign' = $(if ($spec[0] -in @('analyst', 'superadmin')) { $kitchenSinkId } else { $null })
    } | Out-Null
    $users[$spec[0]] = [pscustomobject]@{ UserName = $spec[1]; Password = $password }
}

# Pagination fixture: RESPONSE_PAGE_SIZE is 20, so 25 completed web responses give two pages. The API-created
# response is StatusId 0 and never listed, so the clones get the shape Survey/SaveSurvey writes.
$responseCount = Invoke-FixtureSql @'
DECLARE @owner int = (SELECT OwnerId FROM dbo.SurveyMetaData WHERE SurveyId = @survey);
DECLARE @i int = 1;
WHILE @i <= 25
BEGIN
    DECLARE @id uniqueidentifier = NEWID();
    DECLARE @at datetime = DATEADD(minute, -@i, DATEADD(day, -1, GETDATE()));
    DECLARE @xml nvarchar(max) = N'<SurveyResponse SurveyId="" LastPageVisited="1" HiddenFieldsList="" HighlightedFieldsList="" DisabledFieldsList="" RequiredFieldsList="" RecordBeforeFlag=""><Page PageNumber="1" PageId="1" MetaDataPageId="1"><ResponseDetail QuestionName="Question1">clone '
        + RIGHT('0' + CAST(@i AS nvarchar(2)), 2) + N'</ResponseDetail></Page></SurveyResponse>';
    -- EntitySurveyResponseDao stores RemoveWhitespace(xml).Length and Mapper casts it to long, so it cannot be NULL.
    INSERT dbo.SurveyResponse (ResponseId, SurveyId, DateUpdated, DateCompleted, StatusId, ResponseXML, DateCreated, IsDraftMode,
                               IsLocked, RecordSourceId, ResponseXMLSize)
    VALUES (@id, @survey, @at, @at, 3, @xml, @at, 0, 0, 1, LEN(REPLACE(@xml, N' ', N'')));
    INSERT dbo.SurveyResponseUser (UserId, ResponseId) VALUES (@owner, @id);
    SET @i += 1;
END
SELECT COUNT(*) FROM dbo.SurveyResponse WHERE SurveyId = @survey AND StatusId >= 1;
'@ @{ '@survey' = [guid]$Environment.SurveyId }

[pscustomobject]@{
    KitchenSinkId = $kitchenSinkId.ToString()
    ChildId = $childId.ToString()
    GrandchildId = $grandchildId.ToString()
    ClosedId = $closedId.ToString()
    BaseSurveyResponseCount = [int]$responseCount
    Users = $users
}
