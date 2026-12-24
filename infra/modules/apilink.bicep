// Links the website to the function app, so the site's /api/* requests reach the API on the same address.
param staticWebAppName string
param functionAppId string
param location string

resource staticWebApp 'Microsoft.Web/staticSites@2023-12-01' existing = {
  name: staticWebAppName
}

resource backend 'Microsoft.Web/staticSites/linkedBackends@2023-12-01' = {
  parent: staticWebApp
  // Named after the function app, as staging's link (made before this module) is.
  name: last(split(functionAppId, '/'))
  properties: {
    backendResourceId: functionAppId
    region: location
  }
}
