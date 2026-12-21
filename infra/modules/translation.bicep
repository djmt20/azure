@description('An existing Azure AI resource in this resource group')
param accountName string
param functionAppPrincipalId string

// Cognitive Services OpenAI User
var modelUserRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '5e0bd9bf-7b93-4f28-af87-19fc36ad61bd')

resource account 'Microsoft.CognitiveServices/accounts@2024-10-01' existing = {
  name: accountName
}

// Billed by use. Microsoft retires this model on 2027-04-14: change the model here before then.
resource model 'Microsoft.CognitiveServices/accounts/deployments@2024-10-01' = {
  parent: account
  name: 'product-translation'
  sku: {
    name: 'GlobalStandard'
    capacity: 20
  }
  properties: {
    model: {
      format: 'OpenAI'
      name: 'gpt-4.1-mini'
      version: '2025-04-14'
    }
  }
}

// Lets the API use the model with its own identity, so there is no key to store
resource functionModelRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(account.id, functionAppPrincipalId, modelUserRoleId)
  scope: account
  properties: {
    roleDefinitionId: modelUserRoleId
    principalId: functionAppPrincipalId
    principalType: 'ServicePrincipal'
  }
}

output endpoint string = 'https://${account.properties.customSubDomainName}.openai.azure.com'
output deployment string = model.name
