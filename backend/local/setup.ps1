# Sets up the backend on XAMPP for local development. Safe to run again.
#
#   API       http://localhost/finio-api
#   Database  finio_local
#   Data      C:\xampp\finio-local  (config, mail.log, backups, rate limits)
#
# Apache and MySQL must be running. Apache needs no restart: the API is served by a small
# entry file in htdocs that loads backend/public/index.php from this repo.
param(
    [string]$Xampp = 'C:\xampp',
    [string]$DbName = 'finio_local',
    [string]$DbUser = 'root',
    [string]$DbPassword = ''
)

$ErrorActionPreference = 'Stop'

$backend = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$data = Join-Path $Xampp 'finio-local'
$web = Join-Path $Xampp 'htdocs\finio-api'
$mysql = Join-Path $Xampp 'mysql\bin\mysql.exe'

function ConvertTo-PhpPath([string]$path) { $path.Replace('\', '/') }

# Without a byte-order mark: one before <?php would break the response headers.
function Write-PlainFile([string]$path, [string]$text) {
    [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding $false))
}

if (-not (Test-Path (Join-Path $backend 'vendor\autoload.php'))) {
    throw "PHP dependencies are missing. Run 'composer install' in $backend first."
}

# Database
$auth = @("-u$DbUser")
if ($DbPassword) { $auth += "-p$DbPassword" }
& $mysql @auth -e "CREATE DATABASE IF NOT EXISTS $DbName CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
if ($LASTEXITCODE -ne 0) { throw 'Could not reach MySQL. Is it running in the XAMPP control panel?' }
$schema = ConvertTo-PhpPath (Join-Path $backend 'schema.sql')
& $mysql @auth $DbName -e "source $schema"
if ($LASTEXITCODE -ne 0) { throw 'Importing schema.sql failed.' }

# Data folders, outside htdocs so nothing in them can be requested
foreach ($dir in 'finio-config', 'backups', 'ratelimit') {
    New-Item -ItemType Directory -Force (Join-Path $data $dir) | Out-Null
}

# Config, kept if it is already there
$configPath = Join-Path $data 'finio-config\config.php'
if (-not (Test-Path $configPath)) {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
    $dataPhp = ConvertTo-PhpPath $data
    Write-PlainFile $configPath @"
<?php
// Local development only. Written by backend/local/setup.ps1.
return [
    'db' => [
        'host'     => '127.0.0.1',
        'name'     => '$DbName',
        'user'     => '$DbUser',
        'password' => '$DbPassword',
    ],
    'jwt' => [
        'secret'         => '$secret',
        'access_expiry'  => 365 * 24 * 60 * 60,
        'refresh_expiry' => 90 * 24 * 60 * 60,
    ],
    // No mail is sent: every message is appended to this file.
    'mail' => [
        'log_file' => '$dataPhp/mail.log',
    ],
    'backup_dir'     => '$dataPhp/backups',
    'rate_limit_dir' => '$dataPhp/ratelimit',
    'app_url'        => 'http://localhost/finio-api',
    'allowed_origins' => [
        'http://localhost:5173', 'http://localhost:5174', 'http://localhost:5175',
        'http://localhost:4173', 'http://localhost:4174',
    ],
    'backup_retention_days' => 30,
    'backup_min_keep'       => 10,
    'backup_max_size_mb'    => 10,
];
"@
}

# Apache entry point
New-Item -ItemType Directory -Force $web | Out-Null
Write-PlainFile (Join-Path $web 'index.php') @"
<?php
// Written by backend/local/setup.ps1.
`$_SERVER['HOME'] = '$(ConvertTo-PhpPath $data)';
`$_SERVER['REQUEST_URI'] = substr(`$_SERVER['REQUEST_URI'], strlen('/finio-api')) ?: '/';
require '$(ConvertTo-PhpPath $backend)/public/index.php';
"@
Write-PlainFile (Join-Path $web '.htaccess') @"
# This machine only. Apache listens on the whole network.
Require local
Options -Indexes
# XAMPP's mod_php leaves this header out of `$_SERVER, and the API reads the token from there.
SetEnvIf Authorization "(.+)" HTTP_AUTHORIZATION=`$1
RewriteEngine On
RewriteBase /finio-api/
RewriteCond %{REQUEST_FILENAME} !-f
RewriteRule ^ index.php [L]
"@

Write-Host "API ready at http://localhost/finio-api"
Write-Host "Emailed codes: $(Join-Path $data 'mail.log')"
