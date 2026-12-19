# Dot-source from the repository root for the local Android toolchain.
$local = Join-Path $PSScriptRoot '.tools'
if (Test-Path (Join-Path $local 'sdk')) {
  $env:ANDROID_HOME = Join-Path $local 'sdk'
  $env:GRADLE_USER_HOME = Join-Path $local 'gradle'
  $env:JAVA_HOME = (Get-ChildItem $local -Directory -Filter 'jdk*' | Select-Object -First 1).FullName
  $env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"
}
$env:NODE_ENV = 'development'
