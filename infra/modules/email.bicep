param resourcePrefix string
param tags object
param functionAppPrincipalId string

@description('Where Azure keeps email data at rest')
param dataLocation string = 'United States'

// Communication and Email Service Owner
var emailRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '09976791-48a7-449e-bb21-39d1a415f350')

resource emailService 'Microsoft.Communication/emailServices@2023-04-01' = {
  name: 'email-${resourcePrefix}'
  location: 'global'
  tags: tags
  properties: {
    dataLocation: dataLocation
  }
}

// An Azure-provided sender address. It has low sending limits; add a custom domain for more.
resource domain 'Microsoft.Communication/emailServices/domains@2023-04-01' = {
  parent: emailService
  name: 'AzureManagedDomain'
  location: 'global'
  tags: tags
  properties: {
    domainManagement: 'AzureManaged'
    userEngagementTracking: 'Disabled'
  }
}

resource communication 'Microsoft.Communication/communicationServices@2023-04-01' = {
  name: 'acs-${resourcePrefix}'
  location: 'global'
  tags: tags
  properties: {
    dataLocation: dataLocation
    linkedDomains: [
      domain.id
    ]
  }
}

// Lets the API send with its own identity, so there is no key to store
resource functionEmailRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(communication.id, functionAppPrincipalId, emailRoleId)
  scope: communication
  properties: {
    roleDefinitionId: emailRoleId
    principalId: functionAppPrincipalId
    principalType: 'ServicePrincipal'
  }
}

output endpoint string = 'https://${communication.properties.hostName}'
output from string = 'DoNotReply@${domain.properties.mailFromSenderDomain}'
