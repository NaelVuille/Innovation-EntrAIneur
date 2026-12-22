<#
  Serveur local zéro-dépendance pour Windows PowerShell.
  Lit le fichier .env, stocke tous les utilisateurs dans data/users.json
  avec mots de passe hachés (PBKDF2-HMAC-SHA1 + sel aléatoire),
  sert l'application HTML/PWA sur http://localhost:8080
  et relaie /api/coach vers l'API NVIDIA NIM.
#>

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $root ".env"
$dataDir = Join-Path $root "data"
$usersFile = Join-Path $dataDir "users.json"

if (-not (Test-Path $dataDir)) {
  New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
}
if (-not (Test-Path $usersFile)) {
  [System.IO.File]::WriteAllText($usersFile, "{`n  `"users`": []`n}", [System.Text.Encoding]::UTF8)
}

$envVars = @{
  "NVIDIA_API_KEY"      = ""
  "NVIDIA_TEXT_MODEL"   = "nvidia/nemotron-3.5-lightning-30b-a3b"
  "NVIDIA_VISION_MODEL" = "nvidia/nemotron-3.5-super-vl-120b-a12b"
  "GEMINI_API_KEY"      = ""
  "GEMINI_MODEL"        = "gemini-3.5-flash-lite"
  "FISH_AUDIO_API_KEY"  = ""
  "FISH_AUDIO_VOICE_ID" = ""
  "FISH_AUDIO_MODEL"    = "s2.1-pro"
  "PORT"                = "8080"
}

if (Test-Path $envFile) {
  Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
      $parts = $line.Split("=", 2)
      $envVars[$parts[0].Trim()] = $parts[1].Trim().Trim('"').Trim("'")
    }
  }
}

$port = $envVars["PORT"]
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
$listener.Start()

Write-Host ""
Write-Host "  ENTR-AI-NEUR // SERVEUR LOCAL" -ForegroundColor White
Write-Host "  URL : http://localhost:$port/" -ForegroundColor Green
Write-Host "  Fichier utilisateurs : $usersFile" -ForegroundColor Cyan
$hasKey = $envVars["NVIDIA_API_KEY"].StartsWith("nvapi-") -and -not $envVars["NVIDIA_API_KEY"].Contains("METTRE_VOTRE_CLE")
$hasGeminiKey = -not [string]::IsNullOrWhiteSpace($envVars["GEMINI_API_KEY"]) -and $envVars["GEMINI_API_KEY"].Length -gt 10 -and -not $envVars["GEMINI_API_KEY"].Contains("METTRE_VOTRE_CLE")
Write-Host ("  Cle .env NVIDIA : " + ($(if ($hasKey) { "CHARGEE" } else { "NON CONFIGUREE" }))) -ForegroundColor Yellow
Write-Host ("  Cle .env GEMINI : " + ($(if ($hasGeminiKey) { "CHARGEE (secours actif)" } else { "NON CONFIGUREE" }))) -ForegroundColor Yellow
Write-Host "  Appuyez sur Ctrl+C pour arreter."
Write-Host ""

$mimeTypes = @{
  ".html"        = "text/html; charset=utf-8"
  ".css"         = "text/css; charset=utf-8"
  ".js"          = "application/javascript; charset=utf-8"
  ".json"        = "application/json; charset=utf-8"
  ".webmanifest" = "application/manifest+json; charset=utf-8"
  ".png"         = "image/png"
  ".jpg"         = "image/jpeg"
  ".jpeg"        = "image/jpeg"
  ".svg"         = "image/svg+xml"
  ".ico"         = "image/x-icon"
}

function Send-Json($response, $statusCode, $obj) {
  $json = $obj | ConvertTo-Json -Depth 10 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $response.StatusCode = $statusCode
  $response.ContentType = "application/json; charset=utf-8"
  $response.ContentLength64 = $bytes.Length
  $response.OutputStream.Write($bytes, 0, $bytes.Length)
  $response.OutputStream.Close()
}

function Read-RequestBody($request) {
  $reader = New-Object System.IO.StreamReader($request.InputStream, [System.Text.Encoding]::UTF8)
  $text = $reader.ReadToEnd()
  $reader.Close()
  if ([string]::IsNullOrWhiteSpace($text)) { return $null }
  return ($text | ConvertFrom-Json)
}

function New-PasswordHash($password) {
  $saltBytes = New-Object byte[] 16
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($saltBytes)
  $rng.Dispose()

  $pbkdf2 = New-Object System.Security.Cryptography.Rfc2898DeriveBytes($password, $saltBytes, 10000)
  $hashBytes = $pbkdf2.GetBytes(32)
  $pbkdf2.Dispose()

  return @{
    salt = [Convert]::ToBase64String($saltBytes)
    hash = [Convert]::ToBase64String($hashBytes)
  }
}

function Test-PasswordHash($password, $saltB64, $expectedHashB64) {
  try {
    $saltBytes = [Convert]::FromBase64String($saltB64)
    $expectedBytes = [Convert]::FromBase64String($expectedHashB64)
    $pbkdf2 = New-Object System.Security.Cryptography.Rfc2898DeriveBytes($password, $saltBytes, 10000)
    $actualBytes = $pbkdf2.GetBytes(32)
    $pbkdf2.Dispose()

    if ($actualBytes.Length -ne $expectedBytes.Length) { return $false }
    $diff = 0
    for ($i = 0; $i -lt $actualBytes.Length; $i++) {
      $diff = $diff -bor ($actualBytes[$i] -bxor $expectedBytes[$i])
    }
    return ($diff -eq 0)
  } catch {
    return $false
  }
}

function Read-UsersStore {
  $raw = [System.IO.File]::ReadAllText($usersFile, [System.Text.Encoding]::UTF8)
  if ([string]::IsNullOrWhiteSpace($raw)) { return @() }
  $parsed = $raw | ConvertFrom-Json
  if ($null -eq $parsed.users) { return @() }
  return @($parsed.users)
}

function Write-UsersStore($usersArray) {
  $wrapper = [ordered]@{ users = @($usersArray) }
  $json = $wrapper | ConvertTo-Json -Depth 10
  [System.IO.File]::WriteAllText($usersFile, $json, [System.Text.Encoding]::UTF8)
}

function To-PublicUser($u) {
  $catPts = if ($u.categoryPoints) { $u.categoryPoints } else { @{ dos = 0; yeux = 0; jambes = 0; global = 0 } }
  $catMin = if ($u.categoryMinutes) { $u.categoryMinutes } else { @{ dos = 0; yeux = 0; jambes = 0; global = 0 } }
  $catThr = if ($u.categoryThresholds) { $u.categoryThresholds } else { @{ dos = 60; yeux = 60; jambes = 60; global = 60 } }
  $friendsList = if ($u.friends) { @($u.friends) } else { @() }
  $sentList = if ($u.friendRequestsSent) { @($u.friendRequestsSent) } else { @() }
  $recvList = if ($u.friendRequestsReceived) { @($u.friendRequestsReceived) } else { @() }

  $countsObj = if ($u.completedTodayCounts) { $u.completedTodayCounts } else { @{} }

  return [ordered]@{
    name                   = $u.name
    email                  = $u.email
    assessmentCompleted    = [bool]$u.assessmentCompleted
    assessmentAnswers      = $u.assessmentAnswers
    physicalLevel          = $u.physicalLevel
    points                 = [int]$u.points
    breaks                 = [int]$u.breaks
    minutes                = [int]$u.minutes
    categoryPoints         = $catPts
    categoryMinutes        = $catMin
    categoryThresholds     = $catThr
    zone                   = if ($u.zone) { $u.zone } else { "dos" }
    autoCamera             = [bool]$u.autoCamera
    teasingCoach           = [bool]$u.teasingCoach
    coachStyle             = if ($u.coachStyle) { "$($u.coachStyle)" } elseif ($u.teasingCoach) { "teasing" } else { "default" }
    customCoachContext     = if ($u.customCoachContext) { "$($u.customCoachContext)" } else { "" }
    voiceId                = if ($u.voiceId) { "$($u.voiceId)" } else { "" }
    lastActiveDate         = $u.lastActiveDate
    lastResetWeek          = $u.lastResetWeek
    completedTodayIds      = @($u.completedTodayIds)
    completedTodayCounts   = $countsObj
    friends                = $friendsList
    friendRequestsSent     = $sentList
    friendRequestsReceived = $recvList
  }
}

function Load-ExerciseCatalog {
  $map = @{}
  $exFile = Join-Path $root "js\exercises-data.js"
  if (-not (Test-Path $exFile)) { return $map }
  $lines = Get-Content $exFile -Encoding UTF8
  $curId = $null
  $curZone = "dos"
  foreach ($ln in $lines) {
    if ($ln -match "buildExercise\('([^']+)',\s*'([^']+)'") {
      $curId = $matches[1]
      $curZone = $matches[2]
      $map[$curId] = @{ zone = $curZone; variants = @{} }
    } elseif ($curId -and $ln -match "^\s*([a-z_]+):\s*v\('[^']*',\s*(\d+),\s*(\d+),") {
      $lvl = $matches[1]
      $sec = [int]$matches[2]
      $pts = [int]$matches[3]
      $map[$curId].variants[$lvl] = @{ durationSec = $sec; points = $pts; zone = $curZone }
    }
  }
  return $map
}

$exerciseCatalog = Load-ExerciseCatalog

function Get-ExerciseVariant($exId, $lvl) {
  if (-not $exerciseCatalog.ContainsKey($exId)) { return $null }
  $ex = $exerciseCatalog[$exId]
  $key = if ($lvl -and $ex.variants.ContainsKey($lvl)) { $lvl } else { "modere" }
  return $ex.variants[$key]
}

function Get-WeekStartDateStr([datetime]$dt = [DateTime]::UtcNow) {
  $utc = $dt.ToUniversalTime().Date
  $dow = [int]$utc.DayOfWeek
  $diff = if ($dow -eq 0) { -6 } else { 1 - $dow }
  return $utc.AddDays($diff).ToString("yyyy-MM-dd")
}

function Get-EffectiveResetWeek($u) {
  if ($u.lastResetWeek) { return "$($u.lastResetWeek)".Trim() }
  if ($u.lastActiveDate) {
    try {
      $d = [datetime]::ParseExact("$($u.lastActiveDate)".Trim(), "yyyy-MM-dd", $null)
      return Get-WeekStartDateStr $d
    } catch {}
  }
  return Get-WeekStartDateStr
}

function Normalize-DailyProgress($u) {
  $today = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd")
  $curWeek = Get-WeekStartDateStr
  $prevWeek = Get-EffectiveResetWeek $u
  $changed = $false

  if ($prevWeek -ne $curWeek) {
    $u.points = 0
    $u | Add-Member -NotePropertyName categoryPoints -NotePropertyValue ([pscustomobject]@{ dos = 0; yeux = 0; jambes = 0; global = 0 }) -Force
    $u | Add-Member -NotePropertyName categoryThresholds -NotePropertyValue ([pscustomobject]@{ dos = 60; yeux = 60; jambes = 60; global = 60 }) -Force
    $u | Add-Member -NotePropertyName lastResetWeek -NotePropertyValue $curWeek -Force
    $changed = $true
  } elseif (-not $u.lastResetWeek) {
    $u | Add-Member -NotePropertyName lastResetWeek -NotePropertyValue $curWeek -Force
    $changed = $true
  }

  if ($u.lastActiveDate -ne $today) {
    $u | Add-Member -NotePropertyName lastActiveDate -NotePropertyValue $today -Force
    $u | Add-Member -NotePropertyName completedTodayIds -NotePropertyValue @() -Force
    $u | Add-Member -NotePropertyName completedTodayCounts -NotePropertyValue ([pscustomobject]@{}) -Force
    $changed = $true
  }
  return $changed
}

function Reconcile-UserFriends($u, $allUsers) {
  $existingSet = @{}
  foreach ($item in @($allUsers)) {
    if ($item.email) { $existingSet["$($item.email)".Trim().ToLower()] = $true }
  }
  $meEmail = "$($u.email)".Trim().ToLower()
  $rawFriends = @(Get-UniqueEmails $u.friends | Where-Object { $_ -ne $meEmail })
  $rawSent = @(Get-UniqueEmails $u.friendRequestsSent | Where-Object { $_ -ne $meEmail })
  $rawRecv = @(Get-UniqueEmails $u.friendRequestsReceived | Where-Object { $_ -ne $meEmail })

  $cleanFriends = @($rawFriends | Where-Object { $existingSet.ContainsKey($_) })
  $cleanSent = @($rawSent | Where-Object { $existingSet.ContainsKey($_) -and ($cleanFriends -notcontains $_) })
  $cleanRecv = @($rawRecv | Where-Object { $existingSet.ContainsKey($_) -and ($cleanFriends -notcontains $_) })

  $changed = (($cleanFriends -join ",") -ne ($rawFriends -join ",")) -or
             (($cleanSent -join ",") -ne ($rawSent -join ",")) -or
             (($cleanRecv -join ",") -ne ($rawRecv -join ","))

  $u | Add-Member -NotePropertyName friends -NotePropertyValue @($cleanFriends) -Force
  $u | Add-Member -NotePropertyName friendRequestsSent -NotePropertyValue @($cleanSent) -Force
  $u | Add-Member -NotePropertyName friendRequestsReceived -NotePropertyValue @($cleanRecv) -Force
  return $changed
}

function Get-UniqueEmails($arr) {
  if ($null -eq $arr) { return @() }
  $set = @()
  foreach ($item in @($arr)) {
    $clean = "$item".Trim().ToLower()
    if ($clean -and ($set -notcontains $clean)) {
      $set += $clean
    }
  }
  return @($set)
}

function Build-FriendsView($me, $allUsers) {
  $byEmail = @{}
  foreach ($u in @($allUsers)) {
    $byEmail[$u.email] = $u
  }

  $friendEmails = Get-UniqueEmails $me.friends
  $inEmails = Get-UniqueEmails $me.friendRequestsReceived
  $outEmails = Get-UniqueEmails $me.friendRequestsSent

  $curWeek = Get-WeekStartDateStr
  $mePts = if ((Get-EffectiveResetWeek $me) -eq $curWeek) { [int]$me.points } else { 0 }

  $friends = @(
    [ordered]@{
      name   = $me.name
      email  = $me.email
      points = $mePts
      breaks = [int]$me.breaks
      isUser = $true
    }
  )
  foreach ($em in $friendEmails) {
    if ($byEmail.ContainsKey($em)) {
      $f = $byEmail[$em]
      $fPts = if ((Get-EffectiveResetWeek $f) -eq $curWeek) { [int]$f.points } else { 0 }
      $friends += [ordered]@{
        name   = $f.name
        email  = $f.email
        points = $fPts
        breaks = [int]$f.breaks
        isUser = $false
      }
    }
  }
  $friends = @($friends | Sort-Object -Property points -Descending)

  $incoming = @()
  foreach ($em in $inEmails) {
    $n = if ($byEmail.ContainsKey($em)) { $byEmail[$em].name } else { $em }
    $incoming += [ordered]@{ email = $em; name = $n }
  }

  $outgoing = @()
  foreach ($em in $outEmails) {
    $n = if ($byEmail.ContainsKey($em)) { $byEmail[$em].name } else { $em }
    $outgoing += [ordered]@{ email = $em; name = $n }
  }

  return [ordered]@{
    friends  = @($friends)
    incoming = @($incoming)
    outgoing = @($outgoing)
  }
}

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $req = $context.Request
    $res = $context.Response
    $path = $req.Url.AbsolutePath

    if ($path -eq "/api/health") {
      Send-Json $res 200 @{
        ok = $true
        configured = $hasKey
        textModel = $envVars["NVIDIA_TEXT_MODEL"]
      }
      continue
    }

    # --- GESTION UTILISATEURS DANS data/users.json ---
    if ($path -eq "/api/users" -and $req.HttpMethod -eq "GET") {
      $users = @(Read-UsersStore)
      $emailParam = $req.QueryString["email"]
      if (-not $emailParam) {
        Send-Json $res 400 @{ error = "E-mail requis" }
        continue
      }
      $target = $emailParam.Trim().ToLower()
      $checkOnly = "$($req.QueryString['check'])" -eq "1"
      $idx = -1
      for ($i = 0; $i -lt $users.Count; $i++) {
        if ($users[$i].email -eq $target) { $idx = $i; break }
      }
      if ($checkOnly) {
        Send-Json $res 200 @{ ok = $true; exists = ($idx -ge 0) }
        continue
      }
      if ($idx -lt 0) {
        Send-Json $res 404 @{ error = "Utilisateur introuvable" }
      } else {
        $u = $users[$idx]
        $dChanged = Normalize-DailyProgress $u
        $fChanged = Reconcile-UserFriends $u $users
        if ($dChanged -or $fChanged) {
          $users[$idx] = $u
          Write-UsersStore $users
        }
        Send-Json $res 200 @{ ok = $true; user = (To-PublicUser $u) }
      }
      continue
    }

    if ($path -eq "/api/friends" -and $req.HttpMethod -eq "GET") {
      $emailParam = "$($req.QueryString['email'])".Trim().ToLower()
      if ([string]::IsNullOrWhiteSpace($emailParam)) {
        Send-Json $res 400 @{ error = "E-mail requis" }
        continue
      }
      $users = @(Read-UsersStore)
      $meIdx = -1
      for ($i = 0; $i -lt $users.Count; $i++) {
        if ($users[$i].email -eq $emailParam) { $meIdx = $i; break }
      }
      if ($meIdx -lt 0) {
        Send-Json $res 404 @{ error = "Utilisateur introuvable" }
        continue
      }
      $me = $users[$meIdx]
      if (Reconcile-UserFriends $me $users) {
        $users[$meIdx] = $me
        Write-UsersStore $users
      }
      $view = Build-FriendsView $me $users
      Send-Json $res 200 ([ordered]@{ ok = $true; friends = $view.friends; incoming = $view.incoming; outgoing = $view.outgoing })
      continue
    }

    if ($path -eq "/api/friends" -and $req.HttpMethod -eq "POST") {
      $payload = Read-RequestBody $req
      $action = "$($payload.action)"
      $meEmail = "$($payload.email)".Trim().ToLower()
      $target = "$($payload.targetEmail)".Trim().ToLower()

      if ([string]::IsNullOrWhiteSpace($meEmail) -or [string]::IsNullOrWhiteSpace($target)) {
        Send-Json $res 400 @{ error = "Adresse e-mail requise." }
        continue
      }
      if ($meEmail -eq $target) {
        Send-Json $res 400 @{ error = "Vous ne pouvez pas vous ajouter vous-même." }
        continue
      }

      $users = @(Read-UsersStore)
      $meIdx = -1
      $otherIdx = -1
      for ($i = 0; $i -lt $users.Count; $i++) {
        if ($users[$i].email -eq $meEmail) { $meIdx = $i }
        if ($users[$i].email -eq $target) { $otherIdx = $i }
      }

      if ($meIdx -lt 0) { Send-Json $res 404 @{ error = "Compte introuvable." }; continue }
      if ($otherIdx -lt 0) { Send-Json $res 404 @{ error = "Aucun compte trouvé avec cette adresse e-mail." }; continue }

      $me = $users[$meIdx]
      $other = $users[$otherIdx]

      $meFriends = @(Get-UniqueEmails $me.friends)
      $meSent = @(Get-UniqueEmails $me.friendRequestsSent)
      $meRecv = @(Get-UniqueEmails $me.friendRequestsReceived)
      $otherFriends = @(Get-UniqueEmails $other.friends)
      $otherSent = @(Get-UniqueEmails $other.friendRequestsSent)
      $otherRecv = @(Get-UniqueEmails $other.friendRequestsReceived)

      $msg = ""
      if ($action -eq "request") {
        if ($meFriends -contains $target) {
          Send-Json $res 400 @{ error = "Cette personne est déjà dans vos amis." }; continue
        }
        if ($meSent -contains $target) {
          Send-Json $res 400 @{ error = "Demande déjà envoyée à cette personne." }; continue
        }
        if ($meRecv -contains $target) {
          $meRecv = @($meRecv | Where-Object { $_ -ne $target })
          $otherSent = @($otherSent | Where-Object { $_ -ne $meEmail })
          $meFriends += $target
          $otherFriends += $meEmail
          $msg = "$($other.name) ajouté(e) à vos amis."
        } else {
          $meSent += $target
          $otherRecv += $meEmail
          $msg = "Demande d’amitié envoyée à $($other.name)."
        }
      } elseif ($action -eq "accept") {
        $meRecv = @($meRecv | Where-Object { $_ -ne $target })
        $otherSent = @($otherSent | Where-Object { $_ -ne $meEmail })
        if ($meFriends -notcontains $target) { $meFriends += $target }
        if ($otherFriends -notcontains $meEmail) { $otherFriends += $meEmail }
        $msg = "$($other.name) fait maintenant partie de vos amis."
      } elseif ($action -eq "decline") {
        $meRecv = @($meRecv | Where-Object { $_ -ne $target })
        $otherSent = @($otherSent | Where-Object { $_ -ne $meEmail })
        $msg = "Demande refusée."
      } elseif ($action -eq "remove") {
        $meFriends = @($meFriends | Where-Object { $_ -ne $target })
        $otherFriends = @($otherFriends | Where-Object { $_ -ne $meEmail })
        $msg = "Ami retiré de votre liste."
      } else {
        Send-Json $res 400 @{ error = "Action invalide." }; continue
      }

      $me | Add-Member -NotePropertyName friends -NotePropertyValue @($meFriends) -Force
      $me | Add-Member -NotePropertyName friendRequestsSent -NotePropertyValue @($meSent) -Force
      $me | Add-Member -NotePropertyName friendRequestsReceived -NotePropertyValue @($meRecv) -Force
      $other | Add-Member -NotePropertyName friends -NotePropertyValue @($otherFriends) -Force
      $other | Add-Member -NotePropertyName friendRequestsSent -NotePropertyValue @($otherSent) -Force
      $other | Add-Member -NotePropertyName friendRequestsReceived -NotePropertyValue @($otherRecv) -Force

      $users[$meIdx] = $me
      $users[$otherIdx] = $other
      Write-UsersStore $users

      $view = Build-FriendsView $me $users
      Send-Json $res 200 ([ordered]@{ ok = $true; message = $msg; friends = $view.friends; incoming = $view.incoming; outgoing = $view.outgoing })
      continue
    }

    if ($path -eq "/api/users/register" -and $req.HttpMethod -eq "POST") {
      $payload = Read-RequestBody $req
      $email = "$($payload.email)".Trim().ToLower()
      $password = "$($payload.password)"
      $name = "$($payload.name)".Trim()
      if ([string]::IsNullOrWhiteSpace($name)) { $name = "Utilisateur" }

      if ([string]::IsNullOrWhiteSpace($email)) {
        Send-Json $res 400 @{ error = "Adresse e-mail requise." }
        continue
      }

      $hasUpper = $password -cmatch "[A-Z]"
      $hasLower = $password -cmatch "[a-z]"
      $hasDigit = $password -match "[0-9]"
      $hasSpecial = $password -match "[^A-Za-z0-9]"
      $noEdgeSpaces = $password -eq $password.Trim()
      $localPart = ($email -split "@")[0].Trim().ToLower()
      $containsEmail = ($localPart.Length -ge 3) -and $password.ToLower().Contains($localPart)

      if (-not $noEdgeSpaces) {
        Send-Json $res 400 @{ error = "Le mot de passe ne doit pas commencer ou finir par un espace." }
        continue
      }
      if ($password.Length -lt 8 -or -not $hasUpper -or -not $hasLower -or -not $hasDigit -or -not $hasSpecial) {
        Send-Json $res 400 @{ error = "Le mot de passe doit contenir au moins 8 caractères, 1 majuscule, 1 minuscule, 1 chiffre et 1 caractère spécial." }
        continue
      }
      if ($containsEmail) {
        Send-Json $res 400 @{ error = "Le mot de passe ne doit pas contenir votre adresse e-mail." }
        continue
      }

      $users = @(Read-UsersStore)
      $exists = $users | Where-Object { $_.email -eq $email } | Select-Object -First 1
      if ($exists) {
        Send-Json $res 409 @{ error = "Un compte existe déjà avec cet e-mail. Connectez-vous." }
        continue
      }

      $hashed = New-PasswordHash $password
      $newUser = [ordered]@{
        name                = $name
        email               = $email
        passwordHash        = $hashed.hash
        passwordSalt        = $hashed.salt
        assessmentCompleted = $false
        assessmentAnswers   = $null
        physicalLevel       = $null
        points              = 0
        breaks              = 0
        minutes             = 0
        categoryPoints      = @{ dos = 0; yeux = 0; jambes = 0; global = 0 }
        categoryMinutes     = @{ dos = 0; yeux = 0; jambes = 0; global = 0 }
        categoryThresholds  = @{ dos = 60; yeux = 60; jambes = 60; global = 60 }
        zone                   = "dos"
        autoCamera             = $false
        teasingCoach           = $false
        lastActiveDate         = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd")
        lastResetWeek          = (Get-WeekStartDateStr)
        completedTodayIds      = @()
        friends                = @()
        friendRequestsSent     = @()
        friendRequestsReceived = @()
      }
      $users += $newUser
      Write-UsersStore $users
      Send-Json $res 201 @{ ok = $true; user = (To-PublicUser $newUser) }
      continue
    }

    if ($path -eq "/api/users/login" -and $req.HttpMethod -eq "POST") {
      $payload = Read-RequestBody $req
      $email = "$($payload.email)".Trim().ToLower()
      $password = "$($payload.password)"
      $users = @(Read-UsersStore)
      $found = $users | Where-Object { $_.email -eq $email } | Select-Object -First 1

      $valid = $false
      if ($found) {
        if ($found.passwordHash -and $found.passwordSalt) {
          $valid = Test-PasswordHash $password $found.passwordSalt $found.passwordHash
        } elseif ($found.password -and $found.password -eq $password) {
          $valid = $true
        }
      }

      if (-not $valid) {
        Send-Json $res 401 @{ error = "E-mail ou mot de passe incorrect." }
        continue
      }

      if (Normalize-DailyProgress $found) {
        for ($i = 0; $i -lt $users.Count; $i++) {
          if ($users[$i].email -eq $email) { $users[$i] = $found; break }
        }
        Write-UsersStore $users
      }

      Send-Json $res 200 @{ ok = $true; user = (To-PublicUser $found) }
      continue
    }

    if ($path -eq "/api/users" -and $req.HttpMethod -eq "POST") {
      $payload = Read-RequestBody $req
      $action = "$($payload.action)".Trim()
      $email = "$($payload.email)".Trim().ToLower()
      $exId = "$($payload.exerciseId)".Trim()
      if ([string]::IsNullOrWhiteSpace($email) -or [string]::IsNullOrWhiteSpace($exId)) {
        Send-Json $res 400 @{ error = "E-mail et exercice requis." }
        continue
      }

      $users = @(Read-UsersStore)
      $idx = -1
      for ($i = 0; $i -lt $users.Count; $i++) {
        if ($users[$i].email -eq $email) { $idx = $i; break }
      }
      if ($idx -lt 0) {
        Send-Json $res 404 @{ error = "Utilisateur introuvable" }
        continue
      }

      $u = $users[$idx]
      [void](Normalize-DailyProgress $u)
      $variant = Get-ExerciseVariant $exId $u.physicalLevel
      if (-not $variant) {
        Send-Json $res 400 @{ error = "Exercice inconnu." }
        continue
      }

      $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()

      if ($action -eq "startExercise") {
        $u | Add-Member -NotePropertyName activeExerciseSession -NotePropertyValue ([ordered]@{ exerciseId = $exId; startedAt = $nowMs }) -Force
        [void](Reconcile-UserFriends $u $users)
        $users[$idx] = $u
        Write-UsersStore $users
        Send-Json $res 200 @{ ok = $true; user = (To-PublicUser $u) }
        continue
      }

      if ($action -eq "completeExercise") {
        $sess = $u.activeExerciseSession
        if (-not $sess -or $sess.exerciseId -ne $exId -or -not $sess.startedAt) {
          Send-Json $res 400 @{ error = "Démarrez le chronomètre de cet exercice avant de valider." }
          continue
        }

        $minReqSec = [Math]::Max(10, [int][Math]::Ceiling($variant.durationSec * 0.75))
        $elapsedMs = $nowMs - [int64]$sess.startedAt
        if ($elapsedMs -lt (($minReqSec - 2) * 1000)) {
          $waitLeft = [Math]::Max(1, [int][Math]::Ceiling($minReqSec - ($elapsedMs / 1000.0)))
          Send-Json $res 400 @{ error = "Trop rapide : attendez encore $waitLeft s avant de valider cet exercice." }
          continue
        }

        if ($u.lastExerciseCompletedAt -and ($nowMs - [int64]$u.lastExerciseCompletedAt) -lt 10000) {
          Send-Json $res 429 @{ error = "Validation trop rapprochée." }
          continue
        }

        $doneIds = @($u.completedTodayIds)
        $already = $doneIds -contains $exId
        if (-not $u.completedTodayCounts) {
          $u | Add-Member -NotePropertyName completedTodayCounts -NotePropertyValue ([pscustomobject]@{}) -Force
        }
        $prevCnt = if ($null -ne $u.completedTodayCounts.$exId) { [int]$u.completedTodayCounts.$exId } elseif ($already) { 1 } else { 0 }
        $u.completedTodayCounts | Add-Member -NotePropertyName $exId -NotePropertyValue ($prevCnt + 1) -Force
        $pointsAdded = 0

        if (-not $already) {
          $activeMin = [Math]::Max(1, [int][Math]::Round($variant.durationSec / 60.0))
          $zone = $variant.zone
          $pointsAdded = [int]$variant.points
          $u.points = [int]$u.points + $pointsAdded
          $u.breaks = [int]$u.breaks + 1
          $u.minutes = [int]$u.minutes + $activeMin

          if (-not $u.categoryPoints) { $u | Add-Member -NotePropertyName categoryPoints -NotePropertyValue ([pscustomobject]@{ dos = 0; yeux = 0; jambes = 0; global = 0 }) -Force }
          if (-not $u.categoryMinutes) { $u | Add-Member -NotePropertyName categoryMinutes -NotePropertyValue ([pscustomobject]@{ dos = 0; yeux = 0; jambes = 0; global = 0 }) -Force }
          $curCatPts = [int]($u.categoryPoints.$zone)
          $curCatMin = [int]($u.categoryMinutes.$zone)
          $u.categoryPoints | Add-Member -NotePropertyName $zone -NotePropertyValue ($curCatPts + $pointsAdded) -Force
          $u.categoryMinutes | Add-Member -NotePropertyName $zone -NotePropertyValue ($curCatMin + $activeMin) -Force

          $doneIds += $exId
          $u.completedTodayIds = @($doneIds)
        }

        $u | Add-Member -NotePropertyName activeExerciseSession -NotePropertyValue $null -Force
        $u | Add-Member -NotePropertyName lastExerciseCompletedAt -NotePropertyValue $nowMs -Force
        [void](Reconcile-UserFriends $u $users)
        $users[$idx] = $u
        Write-UsersStore $users
        Send-Json $res 200 @{ ok = $true; user = (To-PublicUser $u); pointsAdded = $pointsAdded; alreadyCompleted = $already }
        continue
      }

      Send-Json $res 400 @{ error = "Action invalide." }
      continue
    }

    if ($path -eq "/api/users" -and $req.HttpMethod -eq "PUT") {
      $payload = Read-RequestBody $req
      $email = "$($payload.email)".Trim().ToLower()
      $users = @(Read-UsersStore)
      $updatedUser = $null

      for ($i = 0; $i -lt $users.Count; $i++) {
        if ($users[$i].email -eq $email) {
          $u = $users[$i]
          [void](Normalize-DailyProgress $u)
          if ($null -ne $payload.name) {
            $trimName = "$($payload.name)".Trim()
            if ($trimName) { $u.name = $trimName }
          }
          if ($null -ne $payload.assessmentCompleted) { $u.assessmentCompleted = [bool]$payload.assessmentCompleted }
          if ($null -ne $payload.assessmentAnswers) { $u.assessmentAnswers = $payload.assessmentAnswers }
          if ($null -ne $payload.physicalLevel) { $u.physicalLevel = "$($payload.physicalLevel)" }
          if ($null -ne $payload.categoryThresholds) {
            if (-not $u.categoryThresholds) { $u | Add-Member -NotePropertyName categoryThresholds -NotePropertyValue ([pscustomobject]@{ dos = 60; yeux = 60; jambes = 60; global = 60 }) -Force }
            foreach ($zKey in @("dos", "yeux", "jambes", "global")) {
              $curThr = [int]($u.categoryThresholds.$zKey)
              $newThr = [int]($payload.categoryThresholds.$zKey)
              $u.categoryThresholds | Add-Member -NotePropertyName $zKey -NotePropertyValue ([Math]::Max($curThr, $newThr)) -Force
            }
          }
          if ($null -ne $payload.zone) { $u.zone = "$($payload.zone)" }
          if ($null -ne $payload.autoCamera) { $u | Add-Member -NotePropertyName autoCamera -NotePropertyValue ([bool]$payload.autoCamera) -Force }
          if ($null -ne $payload.teasingCoach) { $u | Add-Member -NotePropertyName teasingCoach -NotePropertyValue ([bool]$payload.teasingCoach) -Force }
          if ($null -ne $payload.coachStyle -and @("default", "teasing", "custom") -contains "$($payload.coachStyle)") {
            $u | Add-Member -NotePropertyName coachStyle -NotePropertyValue "$($payload.coachStyle)" -Force
          }
          if ($null -ne $payload.customCoachContext) {
            $ctx = "$($payload.customCoachContext)".Trim()
            if ($ctx.Length -gt 220) { $ctx = $ctx.Substring(0, 220) }
            $u | Add-Member -NotePropertyName customCoachContext -NotePropertyValue $ctx -Force
          }
          if ($null -ne $payload.voiceId) {
            $u | Add-Member -NotePropertyName voiceId -NotePropertyValue "$($payload.voiceId)".Trim() -Force
          }
          [void](Reconcile-UserFriends $u $users)
          $users[$i] = $u
          $updatedUser = $u
          break
        }
      }

      if (-not $updatedUser) {
        Send-Json $res 404 @{ error = "Utilisateur introuvable" }
        continue
      }

      Write-UsersStore $users
      Send-Json $res 200 @{ ok = $true; user = (To-PublicUser $updatedUser) }
      continue
    }

    if ($path -eq "/api/users" -and $req.HttpMethod -eq "DELETE") {
      $email = "$($req.QueryString['email'])".Trim().ToLower()
      if ([string]::IsNullOrWhiteSpace($email)) {
        $payload = Read-RequestBody $req
        if ($payload) { $email = "$($payload.email)".Trim().ToLower() }
      }
      if ([string]::IsNullOrWhiteSpace($email)) {
        Send-Json $res 400 @{ error = "E-mail requis" }
        continue
      }

      $users = @(Read-UsersStore)
      $remaining = @($users | Where-Object { $_.email -ne $email })
      if ($remaining.Count -eq $users.Count) {
        Send-Json $res 404 @{ error = "Utilisateur introuvable" }
        continue
      }

      foreach ($other in $remaining) {
        [void](Reconcile-UserFriends $other $remaining)
      }
      Write-UsersStore $remaining
      Send-Json $res 200 @{ ok = $true }
      continue
    }

    # --- RELAIS VOIX FISH AUDIO ---
    if ($path -eq "/api/tts" -and $req.HttpMethod -eq "GET") {
      $defaultVoiceId = "$($envVars['FISH_AUDIO_VOICE_ID'])".Trim()
      $voicesList = @(@{ id = "default"; name = "Voix par défaut"; voiceId = $defaultVoiceId })
      Send-Json $res 200 @{ ok = $true; voices = $voicesList }
      continue
    }

    if ($path -eq "/api/tts" -and $req.HttpMethod -eq "POST") {
      $fishKey = "$($envVars['FISH_AUDIO_API_KEY'])".Trim()
      if ([string]::IsNullOrWhiteSpace($fishKey) -or $fishKey.Contains("METTRE_VOTRE_CLE")) {
        Send-Json $res 503 @{ error = "FISH_AUDIO_API_KEY non configurée dans .env" }
        continue
      }

      $payload = Read-RequestBody $req
      $txt = "$($payload.text)".Trim()
      if ([string]::IsNullOrWhiteSpace($txt)) {
        Send-Json $res 400 @{ error = "Texte requis" }
        continue
      }
      if ($txt.Length -gt 400) { $txt = $txt.Substring(0, 400) }

      $fishObj = [ordered]@{ text = $txt; format = "mp3"; mp3_bitrate = 64; latency = "balanced" }
      $voiceId = if ($payload.voiceId) { "$($payload.voiceId)".Trim() } else { "$($envVars['FISH_AUDIO_VOICE_ID'])".Trim() }
      if (-not [string]::IsNullOrWhiteSpace($voiceId)) {
        $fishObj["reference_id"] = $voiceId
      }
      $fishModel = if ([string]::IsNullOrWhiteSpace($envVars["FISH_AUDIO_MODEL"])) { "s2.1-pro" } else { $envVars["FISH_AUDIO_MODEL"].Trim() }
      $fishJsonBytes = [System.Text.Encoding]::UTF8.GetBytes(($fishObj | ConvertTo-Json -Compress))

      try {
        $webReq = [System.Net.HttpWebRequest]::Create("https://api.fish.audio/v1/tts")
        $webReq.Method = "POST"
        $webReq.ContentType = "application/json"
        $webReq.Headers.Add("Authorization", "Bearer $fishKey")
        $webReq.Headers.Add("model", $fishModel)
        $webReq.ContentLength = $fishJsonBytes.Length
        $reqStream = $webReq.GetRequestStream()
        $reqStream.Write($fishJsonBytes, 0, $fishJsonBytes.Length)
        $reqStream.Close()

        $webRes = $webReq.GetResponse()
        $respStream = $webRes.GetResponseStream()
        $mem = New-Object System.IO.MemoryStream
        $respStream.CopyTo($mem)
        $audioBytes = $mem.ToArray()
        $mem.Dispose(); $respStream.Dispose(); $webRes.Close()

        $res.StatusCode = 200
        $res.ContentType = "audio/mpeg"
        $res.ContentLength64 = $audioBytes.Length
        $res.OutputStream.Write($audioBytes, 0, $audioBytes.Length)
        $res.OutputStream.Close()
      } catch {
        Send-Json $res 502 @{ error = $_.Exception.Message }
      }
      continue
    }

    # --- RELAIS IA (NVIDIA + SECOURS GEMINI GRATUIT) ---
    if ($path -eq "/api/coach" -and $req.HttpMethod -eq "GET") {
      Send-Json $res 200 @{
        ok = $true
        configured = ($hasKey -or $hasGeminiKey)
        nvidiaConfigured = $hasKey
        geminiConfigured = $hasGeminiKey
        textModel = $envVars["NVIDIA_TEXT_MODEL"]
        visionModel = $envVars["NVIDIA_VISION_MODEL"]
        geminiModel = $envVars["GEMINI_MODEL"]
      }
      continue
    }

    if ($path -eq "/api/coach" -and $req.HttpMethod -eq "POST") {
      if (-not $hasKey -and -not $hasGeminiKey) {
        Send-Json $res 503 @{ error = "Aucune clé IA configurée dans .env (NVIDIA_API_KEY ou GEMINI_API_KEY)"; code = "MISSING_API_KEY" }
        continue
      }

      $payload = Read-RequestBody $req
      $hasImage = $null -ne $payload.imageBase64 -and "$($payload.imageBase64)".Length -gt 20
      $lastError = ""

      if ($hasKey) {
        $defaultVision = "nvidia/nemotron-3.5-super-vl-120b-a12b"
        $defaultText = "nvidia/nemotron-3.5-lightning-30b-a3b"
        $retiredModels = @("meta/llama-3.2-11b-vision-instruct", "meta/llama-3.2-90b-vision-instruct", "meta/llama-3.3-70b-instruct")
        $configuredModel = if ($hasImage) { "$($envVars['NVIDIA_VISION_MODEL'])".Trim() } else { "$($envVars['NVIDIA_TEXT_MODEL'])".Trim() }
        $model = if ([string]::IsNullOrWhiteSpace($configuredModel) -or ($retiredModels -contains $configuredModel)) {
          if ($hasImage) { $defaultVision } else { $defaultText }
        } else {
          $configuredModel
        }

        $userContent = if ($hasImage) {
          @(
            @{ type = "text"; text = "$($payload.prompt)" },
            @{ type = "image_url"; image_url = @{ url = "$($payload.imageBase64)" } }
          )
        } else {
          "$($payload.prompt)"
        }

        $nimBody = @{
          model = $model
          messages = @(
            @{ role = "system"; content = "$($payload.systemPrompt)" },
            @{ role = "user"; content = $userContent }
          )
          max_tokens = 140
          temperature = 0.25
          chat_template_kwargs = @{ enable_thinking = $false }
        } | ConvertTo-Json -Depth 10

        try {
          $nimRes = Invoke-RestMethod -Uri "https://integrate.api.nvidia.com/v1/chat/completions" `
            -Method Post `
            -Headers @{ "Authorization" = "Bearer $($envVars['NVIDIA_API_KEY'])"; "Content-Type" = "application/json" } `
            -Body ([System.Text.Encoding]::UTF8.GetBytes($nimBody))
          $reply = "$($nimRes.choices[0].message.content)".Trim()
          if (-not [string]::IsNullOrWhiteSpace($reply)) {
            Send-Json $res 200 @{ reply = $reply; model = $model; provider = "nvidia" }
            continue
          }
          $lastError = "Réponse vide du modèle IA NVIDIA"
        } catch {
          $lastError = $_.Exception.Message
        }
      }

      if ($hasGeminiKey) {
        $geminiModel = if ([string]::IsNullOrWhiteSpace($envVars["GEMINI_MODEL"])) { "gemini-3.5-flash-lite" } else { $envVars["GEMINI_MODEL"] }
        $gParts = @(
          @{ text = $(if ([string]::IsNullOrWhiteSpace("$($payload.prompt)")) { "Analyse cette posture." } else { "$($payload.prompt)" }) }
        )
        if ($hasImage) {
          $imgStr = "$($payload.imageBase64)"
          if ($imgStr -match "^data:([^;]+);base64,(.+)$") {
            $gParts += @{ inlineData = @{ mimeType = $Matches[1]; data = $Matches[2] } }
          } else {
            $gParts += @{ inlineData = @{ mimeType = "image/jpeg"; data = $imgStr } }
          }
        }
        $gBody = @{
          systemInstruction = @{ parts = @(@{ text = $(if ([string]::IsNullOrWhiteSpace("$($payload.systemPrompt)")) { "Tu es un coach posture cru, taquin et ultra bref en français." } else { "$($payload.systemPrompt)" }) }) }
          contents = @(@{ role = "user"; parts = $gParts })
          generationConfig = @{ maxOutputTokens = 140; temperature = 0.25 }
        } | ConvertTo-Json -Depth 10

        try {
          $gUri = "https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=$($envVars['GEMINI_API_KEY'])"
          $gRes = Invoke-RestMethod -Uri $gUri -Method Post -Headers @{ "Content-Type" = "application/json" } -Body ([System.Text.Encoding]::UTF8.GetBytes($gBody))
          $gReply = (($gRes.candidates[0].content.parts | ForEach-Object { $_.text }) -join "").Trim()
          if (-not [string]::IsNullOrWhiteSpace($gReply)) {
            Send-Json $res 200 @{ reply = $gReply; model = $geminiModel; provider = "gemini" }
            continue
          }
          $lastError = "Réponse vide du modèle Gemini"
        } catch {
          $lastError = $_.Exception.Message
        }
      }

      Send-Json $res 502 @{ error = $lastError; code = "UPSTREAM_ERROR" }
      continue
    }

    # --- FICHIERS STATIQUES ---
    $relPath = if ($path -eq "/") { "index.html" } else { $path.TrimStart("/").Replace("/", "\") }
    $fullPath = [System.IO.Path]::GetFullPath((Join-Path $root $relPath))

    if (-not $fullPath.StartsWith($root) -or -not (Test-Path $fullPath -PathType Leaf)) {
      $res.StatusCode = 404
      $res.OutputStream.Close()
      continue
    }

    $ext = [System.IO.Path]::GetExtension($fullPath).ToLower()
    $res.ContentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }
    $fileBytes = [System.IO.File]::ReadAllBytes($fullPath)
    $res.StatusCode = 200
    $res.ContentLength64 = $fileBytes.Length
    $res.OutputStream.Write($fileBytes, 0, $fileBytes.Length)
    $res.OutputStream.Close()
  }
} finally {
  $listener.Stop()
}
