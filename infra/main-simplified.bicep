targetScope = 'subscription'

@minLength(1)
@maxLength(64)
param environmentName string

@minLength(1)
param location string

param sessionId string

param deployedBy string

param createdAt string

@secure()
param authJwtSecret string

@secure()
param appSecretKey string = newGuid()

var resourcePrefix = 'marketplace-prod-5486'
var suffix = '5486'
var tags = {
  'app-onboard-skill': 'true'
  'app-onboard-session-id': sessionId
  'created-at': createdAt
  environment: environmentName
  'deployed-by': deployedBy
}

// Get existing resource group (created in earlier deployment)
resource rg 'Microsoft.Resources/resourceGroups@2023-07-01' existing = {
  name: 'rg-${resourcePrefix}'
}

// Deploy storage module
module storage './modules/storage.bicep' = {
  name: 'storage'
  scope: rg
  params: {
    location: location
    tags: tags
  }
}

// Deploy logging module
module logging './modules/logging.bicep' = {
  name: 'logging'
  scope: rg
  params: {
    location: location
    resourcePrefix: resourcePrefix
    tags: tags
  }
}

// Deploy PostgreSQL module
module postgres './modules/postgres.bicep' = {
  name: 'postgres'
  scope: rg
  params: {
    location: location
    resourcePrefix: resourcePrefix
    tags: tags
    deployedBy: deployedBy
  }
}

output storageAccountId string = storage.outputs.accountId
output storageAccountName string = storage.outputs.accountName
output logAnalyticsWorkspaceId string = logging.outputs.workspaceId
output postgresServerId string = postgres.outputs.id
output postgresHost string = postgres.outputs.host
output postgresDbName string = postgres.outputs.dbName
output postgresUser string = postgres.outputs.appDbUser
