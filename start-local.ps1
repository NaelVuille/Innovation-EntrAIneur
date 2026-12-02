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
      $envVars[$parts[0].Trim()] = $parts[1].Trim()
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
Write-Host ("  Cle .env NVIDIA : " + ($(if ($hasKey) { "CHARGEE" } else { "NON CONFIGUREE (mode local actif)" }))) -ForegroundColor Yellow
Write-Host "  Appuyez sur Ctrl+C pour arreter."
Write-Host ""

$mimeTypes = @{
  ".html"        = "text/html; charset=utf-8"
  ".css"         = "text/css; charset=utf-8"
  ".js"          = "application/javascript; charset=utf-8"
  ".json"        = "application/json; charset=utf-8"
  ".webmanifest" = "application/manifest+json; charset=utf-8"
  ".png"         = "image/png"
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
    lastActiveDate         = $u.lastActiveDate
    completedTodayIds      = @($u.completedTodayIds)
    friends                = $friendsList
    friendRequestsSent     = $sentList
    friendRequestsReceived = $recvList
  }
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

  $friends = @(
    [ordered]@{
      name   = $me.name
      email  = $me.email
      points = [int]$me.points
      breaks = [int]$me.breaks
      isUser = $true
    }
  )
  foreach ($em in $friendEmails) {
    if ($byEmail.ContainsKey($em)) {
      $f = $byEmail[$em]
      $friends += [ordered]@{
        name   = $f.name
        email  = $f.email
        points = [int]$f.points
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
      $users = Read-UsersStore
      $emailParam = $req.QueryString["email"]
      if (-not $emailParam) {
        Send-Json $res 400 @{ error = "E-mail requis" }
        continue
      }
      $target = $emailParam.Trim().ToLower()
      $found = $users | Where-Object { $_.email -eq $target } | Select-Object -First 1
      if (-not $found) {
        Send-Json $res 404 @{ error = "Utilisateur introuvable" }
      } else {
        Send-Json $res 200 @{ ok = $true; user = (To-PublicUser $found) }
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
      $me = $users | Where-Object { $_.email -eq $emailParam } | Select-Object -First 1
      if (-not $me) {
        Send-Json $res 404 @{ error = "Utilisateur introuvable" }
        continue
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
        lastActiveDate         = (Get-Date -Format "yyyy-MM-dd")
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

      Send-Json $res 200 @{ ok = $true; user = (To-PublicUser $found) }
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
          if ($null -ne $payload.name) { $u.name = "$($payload.name)" }
          if ($null -ne $payload.assessmentCompleted) { $u.assessmentCompleted = [bool]$payload.assessmentCompleted }
          if ($null -ne $payload.assessmentAnswers) { $u.assessmentAnswers = $payload.assessmentAnswers }
          if ($null -ne $payload.physicalLevel) { $u.physicalLevel = "$($payload.physicalLevel)" }
          if ($null -ne $payload.points) { $u.points = [int]$payload.points }
          if ($null -ne $payload.breaks) { $u.breaks = [int]$payload.breaks }
          if ($null -ne $payload.minutes) { $u.minutes = [int]$payload.minutes }
          if ($null -ne $payload.categoryPoints) { $u | Add-Member -NotePropertyName categoryPoints -NotePropertyValue $payload.categoryPoints -Force }
          if ($null -ne $payload.categoryMinutes) { $u | Add-Member -NotePropertyName categoryMinutes -NotePropertyValue $payload.categoryMinutes -Force }
          if ($null -ne $payload.categoryThresholds) { $u | Add-Member -NotePropertyName categoryThresholds -NotePropertyValue $payload.categoryThresholds -Force }
          if ($null -ne $payload.zone) { $u.zone = "$($payload.zone)" }
          if ($null -ne $payload.autoCamera) { $u | Add-Member -NotePropertyName autoCamera -NotePropertyValue ([bool]$payload.autoCamera) -Force }
          if ($null -ne $payload.lastActiveDate) { $u.lastActiveDate = "$($payload.lastActiveDate)" }
          if ($null -ne $payload.completedTodayIds) { $u.completedTodayIds = @($payload.completedTodayIds) }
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

    # --- RELAIS VOIX FISH AUDIO ---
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

      $fishObj = [ordered]@{ text = $txt; format = "mp3" }
      $voiceId = "$($envVars['FISH_AUDIO_VOICE_ID'])".Trim()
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

    # --- RELAIS IA NVIDIA ---
    if ($path -eq "/api/coach" -and $req.HttpMethod -eq "POST") {
      if (-not $hasKey) {
        Send-Json $res 503 @{ error = "NVIDIA_API_KEY absente ou placeholder dans .env" }
        continue
      }

      $payload = Read-RequestBody $req
      $hasImage = $null -ne $payload.imageBase64 -and "$($payload.imageBase64)".Length -gt 20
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
        max_tokens = 90
        temperature = 0.45
        chat_template_kwargs = @{ enable_thinking = $false }
      } | ConvertTo-Json -Depth 10

      try {
        $nimRes = Invoke-RestMethod -Uri "https://integrate.api.nvidia.com/v1/chat/completions" `
          -Method Post `
          -Headers @{ "Authorization" = "Bearer $($envVars['NVIDIA_API_KEY'])"; "Content-Type" = "application/json" } `
          -Body ([System.Text.Encoding]::UTF8.GetBytes($nimBody))
        $reply = "$($nimRes.choices[0].message.content)".Trim()
        if ([string]::IsNullOrWhiteSpace($reply)) {
          Send-Json $res 502 @{ error = "Réponse vide du modèle IA" }
        } else {
          Send-Json $res 200 @{ reply = $reply; model = $model }
        }
      } catch {
        Send-Json $res 502 @{ error = $_.Exception.Message }
      }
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
