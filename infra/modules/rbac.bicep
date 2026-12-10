param functionAppPrincipalId string
param storageAccountId string

var storageAccountName = last(split(storageAccountId, '/'))

resource productStorage 'Microsoft.Storage/storageAccounts@2023-01-01' existing = {
  name: storageAccountName
}

// Grant the Function App managed identity "Storage Blob Data Contributor" on the storage account
resource storageBlobDataContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storageAccountId, functionAppPrincipalId, 'ba92f5b4-2d11-453d-a403-e96b0029c9fe', 'account-scope')
  scope: productStorage
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
    principalId: functionAppPrincipalId
    principalType: 'ServicePrincipal'
  }
}

// PostgreSQL has built-in Entra admin and MI support, configured in the postgres module
// RBAC roles are granted post-deploy via database configuration

output storageBlobRoleAssignmentId string = storageBlobDataContributor.id
