targetScope = 'subscription'

@minLength(1)
@maxLength(64)
param environmentName string

@minLength(1)
param location string

@description('Existing Azure AI resource that translates product descriptions. Leave empty to go without.')
param aiAccountName string = ''
param aiResourceGroup string = 'rg-marketplace-prod-5486'

param postgresLocation string = 'centralus'

param staticWebAppLocation string = 'westus2'

param sessionId string

param deployedBy string

param deployerObjectId string

param postgresAdminExists bool = false

param createdAt string

@secure()
param authJwtSecret string

@secure()
param appSecretKey string = newGuid()

@secure()
param stripeSecretKey string = ''

@secure()
param stripeWebhookSecret string = ''

@description('Names every resource: marketplace-prod-5486 is staging (its names predate production), marketplace-live-5486 is production.')
param resourcePrefix string = 'marketplace-prod-5486'

@description('The site\'s public address, used in emails and Stripe return links. Empty means the Static Web App\'s own address.')
param publicAppUrl string = ''
var tags = {
  'app-onboard-skill': 'true'
  'app-onboard-session-id': sessionId
  'created-at': createdAt
  environment: environmentName
  'deployed-by': deployedBy
}

resource rg 'Microsoft.Resources/resourceGroups@2023-07-01' = {
  name: 'rg-${resourcePrefix}'
  location: location
  tags: tags
}

module storage './modules/storage.bicep' = {
  name: 'storage'
  scope: rg
  params: {
    location: location
    tags: tags
  }
}

module postgres './modules/postgres.bicep' = {
  name: 'postgres'
  scope: rg
  params: {
    location: postgresLocation
    resourcePrefix: resourcePrefix
    tags: tags
    entraAdminObjectId: deployerObjectId
    entraAdminName: deployedBy
    createEntraAdmin: !postgresAdminExists
  }
}

module staticWebApp './modules/staticwebapp.bicep' = {
  name: 'staticWebApp'
  scope: rg
  params: {
    location: staticWebAppLocation
    resourcePrefix: resourcePrefix
    tags: tags
  }
}

module functionApp './modules/functions.bicep' = {
  name: 'functionApp'
  scope: rg
  params: {
    location: location
    resourcePrefix: resourcePrefix
    tags: tags
    postgresHost: postgres.outputs.host
    postgresDb: postgres.outputs.dbName
    storageAccountName: storage.outputs.accountName
    allowedOrigin: 'https://${staticWebApp.outputs.endpoint}'
    deployerObjectId: deployerObjectId
    authJwtSecret: authJwtSecret
    appSecretKey: appSecretKey
    stripeSecretKey: stripeSecretKey
    stripeWebhookSecret: stripeWebhookSecret
    publicAppUrl: empty(publicAppUrl) ? 'https://${staticWebApp.outputs.endpoint}' : publicAppUrl
  }
}

// The website sends /api requests to the function app.
module apiLink './modules/apilink.bicep' = {
  name: 'apiLink'
  scope: rg
  params: {
    staticWebAppName: staticWebApp.outputs.name
    functionAppId: functionApp.outputs.id
    location: location
  }
}

module logging './modules/logging.bicep' = {
  name: 'logging'
  scope: rg
  params: {
    location: location
    resourcePrefix: resourcePrefix
    tags: tags
  }
}

module rbac './modules/rbac.bicep' = {
  name: 'rbac'
  scope: rg
  params: {
    functionAppPrincipalId: functionApp.outputs.principalId
    storageAccountId: storage.outputs.id
  }
}

module email './modules/email.bicep' = {
  name: 'email'
  scope: rg
  params: {
    resourcePrefix: resourcePrefix
    tags: tags
    functionAppPrincipalId: functionApp.outputs.principalId
  }
}

module translation 'modules/translation.bicep' = if (!empty(aiAccountName)) {
  name: 'translation'
  scope: resourceGroup(aiResourceGroup)
  params: {
    accountName: aiAccountName
    functionAppPrincipalId: functionApp.outputs.principalId
  }
}

output resourceGroupName string = rg.name
output staticWebAppEndpoint string = staticWebApp.outputs.endpoint
output functionAppEndpoint string = functionApp.outputs.endpoint
// Set these on the function app as EMAIL_ENDPOINT and EMAIL_FROM
output emailEndpoint string = email.outputs.endpoint
output emailFrom string = email.outputs.from
// Set these on the function app as TRANSLATION_ENDPOINT and TRANSLATION_DEPLOYMENT
output translationEndpoint string = translation.?outputs.endpoint ?? ''
output translationDeployment string = translation.?outputs.deployment ?? ''
