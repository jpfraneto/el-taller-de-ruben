# El Taller · una línea que deja a Rubén andando en Windows y abre su hoja en el navegador. El gemelo de install.sh (Mac).
#   irm https://turuben.cl/taller.ps1 | iex        (en PowerShell: tecla Windows, escribe "powershell", Enter, y pega)
#   $env:TALLER_CODIGO='K7P2-QX9M'; irm https://turuben.cl/taller.ps1 | iex    (con el código de su espacio)
# Baja su propio Python, Git (si el computador no lo tiene: Claude Code lo necesita) y El Taller; lo deja arrancando solo
# al iniciar sesión (sin permisos de administrador) y abre la hoja. Todo lo demás se hace ahí, con botones.
# Volver a correrla actualiza. taller.ps1 es un arranque ASCII que baja este archivo (UTF-8 con BOM, para PowerShell 5.1).
# Con la contraseña de la página (irm https://turuben.cl/taller.ps1/<t> | iex: turuben.cl pone $env:TALLER_AVISO), la página
# que la copió va mostrando en qué va esto, y al final ella misma sigue a la misión 1 (Avisar, abajo; igual que install.sh).
# Pruebas: TALLER_HOME · TALLER_URL (servidor.tar.gz) · TALLER_NO_ABRIR=1 · TALLER_MAESTRO=<UMBRAL_SUR.md>
# Todo va dentro de una función que se llama al final: una descarga cortada no ejecuta medio script.

function Instalar-ElTaller {
    # (sin $ErrorActionPreference = 'Stop': en PowerShell 5.1 convierte lo que un programa escribe en stderr en un error)
    $ProgressPreference = 'SilentlyContinue'  # en PowerShell 5.1 la barra de progreso hace las descargas 10 veces más lentas
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    function Ok($t) { Write-Host '  ' -NoNewline; Write-Host ([char]0x2713) -ForegroundColor Green -NoNewline; Write-Host " $t" }
    function Para($t) { Write-Host ''; Write-Host "  $t" -ForegroundColor Yellow; Write-Host ''; throw 'parado' }
    # La misión 0 en vivo: le cuenta a la página de turuben.cl que espera en qué paso va esto. Solo el paso, y al final el
    # puerto de la hoja; nada del computador. Nunca frena ni rompe la instalación. Devuelve lo que contesta.
    function Avisar($paso, $extra) {
        if ("$env:TALLER_AVISO" -notmatch '^https?://[A-Za-z0-9.:-]+/avance/[a-z0-9]{12}$') { return '' }
        try { return (Invoke-WebRequest -UseBasicParsing -Method Post -TimeoutSec 4 -Uri "$($env:TALLER_AVISO)?paso=$paso$extra").Content } catch { return '' }
    }
    function Bajar($url, $destino, $sha) {
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $destino -ErrorAction Stop
        if ($sha -and ((Get-FileHash -Algorithm SHA256 $destino).Hash.ToLower() -ne $sha)) { Para 'La descarga llegó dañada. Vuelve a intentarlo en un rato.' }
    }

    Write-Host ''
    Write-Host 'El Taller' -ForegroundColor White -NoNewline; Write-Host ' · dejando a Rubén listo en este computador (un par de minutos)…'
    Avisar 'empezo' '' | Out-Null

    if ([Environment]::OSVersion.Version.Build -lt 17763) { Para 'Rubén necesita Windows 10 (versión 1809) o más nuevo. Escríbele a JP: +56 9 8549 1126' }
    $arq = $env:PROCESSOR_ARCHITEW6432; if (-not $arq) { $arq = $env:PROCESSOR_ARCHITECTURE }
    $arm = ($arq -eq 'ARM64')
    $base = Join-Path $HOME 'ElTaller'; if ($env:TALLER_HOME) { $base = $env:TALLER_HOME }
    $priv = Join-Path $env:LOCALAPPDATA 'ElTaller'
    New-Item -ItemType Directory -Force -Path $base, $priv | Out-Null
    $tar = Join-Path $env:SystemRoot 'System32\tar.exe'  # el de Windows (el tar de Git lee "C:" como otro computador)
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('eltaller-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Force -Path $tmp | Out-Null
    try {
        # Python propio (python-build-standalone 20261026, CPython 3.12.16): no depende de lo que tenga el computador
        $py = Join-Path $base '.python\python.exe'
        $sano = $false
        if (Test-Path $py) { & $py -c 'import ssl, sqlite3' 2>$null; $sano = ($LASTEXITCODE -eq 0) }
        if (-not $sano) {
            if ($arm) { $t = 'aarch64'; $sum = '3b2e4da9209cec3e0eaf4db31176977a88df32d598ff94a7899c34cd8304db04' }
            else { $t = 'x86_64'; $sum = '1f2ab53880fc67ea323398c6388e05af28addc99a8e389209f08a51fdff4b149' }
            $url = "https://github.com/astral-sh/python-build-standalone/releases/download/20261026/cpython-3.12.16%2B20261026-$t-pc-windows-msvc-install_only_stripped.tar.gz"
            Bajar $url (Join-Path $tmp 'py.tgz') $sum
            & $tar -xzf (Join-Path $tmp 'py.tgz') -C $tmp
            if ($LASTEXITCODE -ne 0) { Para 'No pude abrir Python. Vuelve a intentarlo en un rato.' }
            if (Test-Path (Join-Path $base '.python')) { Remove-Item -Recurse -Force (Join-Path $base '.python') }
            Move-Item (Join-Path $tmp 'python') (Join-Path $base '.python') -ErrorAction Stop
        }
        Ok 'Python'
        Avisar 'python' '' | Out-Null

        # Git: el historial del negocio (para deshacer) y el bash con el que trabaja Claude Code. Si el computador no lo
        # tiene, el portátil oficial (git-for-windows), en ~/ElTaller/.git-win: sin instalar nada ni pedir permisos.
        $git = Join-Path $base '.git-win'
        if (-not (Get-Command git -ErrorAction SilentlyContinue) -and -not (Test-Path (Join-Path $git 'bin\bash.exe'))) {
            if ($arm) { $n = 'PortableGit-2.56.1.2-arm64.7z.exe'; $sum = '6f417e0941afd7fb2db81ffea2984bb77b8df23e595cb183bc38fb3b6d43e30e' }
            else { $n = 'PortableGit-2.56.1.2-64-bit.7z.exe'; $sum = '61c3b2828a05e801c8b0f70abfd6df3d8af8c25dfd117d96aadb28f6f326f391' }
            Bajar "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/$n" (Join-Path $tmp $n) $sum
            Start-Process -FilePath (Join-Path $tmp $n) -ArgumentList '-y', "-o`"$git`"" -Wait -WindowStyle Hidden
            if (-not (Test-Path (Join-Path $git 'bin\bash.exe'))) { Para 'No pude dejar Git listo. Vuelve a intentarlo en un rato.' }
        }
        Ok 'Git'
        Avisar 'git' '' | Out-Null

        # El Taller: el servidor, la hoja y lo que Rubén sabe hacer
        $url = 'https://turuben.cl/taller/servidor.tar.gz'; if ($env:TALLER_URL) { $url = $env:TALLER_URL }
        Bajar $url (Join-Path $tmp 's.tgz') ''
        & $tar -xzf (Join-Path $tmp 's.tgz') -C $tmp
        if ($LASTEXITCODE -ne 0) { Para 'No pude abrir El Taller. Vuelve a intentarlo en un rato.' }
        New-Item -ItemType Directory -Force -Path (Join-Path $base '.servidor') | Out-Null
        Copy-Item -Recurse -Force (Join-Path $tmp 'servidor\*') (Join-Path $base '.servidor') -ErrorAction Stop
        Ok 'El Taller'
        Avisar 'taller' '' | Out-Null

        # ¿Vino con código? El panel lo toma y baja el negocio desde su espacio en El Taller
        $codigo = "$env:TALLER_CODIGO".Trim()
        if ($codigo) {
            if ($codigo -notmatch '^[A-Za-z0-9-]{8,24}$') { Para "Ese código no se ve bien ($codigo). Cópialo de nuevo desde el mensaje de Rubén." }
            [IO.File]::WriteAllText((Join-Path $priv 'codigo-pendiente'), $codigo)
            Ok "Tu código: $codigo"
        }
        # ¿Vino con el maestro del negocio? (ensayos sin código): nace el negocio con su nombre
        if ($env:TALLER_MAESTRO) {
            if (-not (Test-Path $env:TALLER_MAESTRO)) { Para "No encuentro $($env:TALLER_MAESTRO)." }
            New-Item -ItemType Directory -Force -Path (Join-Path $priv 'maestro') | Out-Null
            Copy-Item -Force $env:TALLER_MAESTRO (Join-Path $priv 'maestro')
            Ok "Tu negocio, por escrito: $(Split-Path -Leaf $env:TALLER_MAESTRO)"
        }

        # Que arranque solo (al iniciar sesión, y si se cae se levanta). Si otro programa usa el 4747, elige otro y lo dice.
        $salida = & $py -X utf8 (Join-Path $base '.servidor\taller.py') --arranque 2>&1 | Out-String
        $panel = ''
        foreach ($l in ($salida -split "`r?`n")) { if ($l -match '^PANEL (\S+)') { $panel = $Matches[1] } }
        if (-not $panel) { Write-Host $salida; Para "No pude dejarlo arrancando solo. Mándale a JP una foto de esta pantalla." }
        $vivo = $false
        $prueba = $panel -replace '//localhost:', '//127.0.0.1:'  # (localhost prueba primero ::1)
        foreach ($i in 1..60) {
            try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "$prueba/" | Out-Null; $vivo = $true; break } catch { Start-Sleep -Seconds 1 }
        }
        if (-not $vivo) { Para "La hoja no respondió en $panel. Mándale a JP lo que dice este archivo: $priv\servidor.log" }
        Ok 'Arranca solo'
        Avisar 'arranca' '' | Out-Null

        # «Rubén» en el escritorio y en el menú Inicio: abre su hoja, y si Rubén se había caído, primero lo levanta
        # (taller.py --despertar). Es lo único que Mati tiene que recordar si algo no anda.
        try {
            $sh = New-Object -ComObject WScript.Shell
            foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
                if (-not $dir) { continue }
                Remove-Item -Force (Join-Path $dir 'Rubén.url') -ErrorAction SilentlyContinue  # el acceso de antes (solo abría la hoja)
                $l = $sh.CreateShortcut((Join-Path $dir 'Rubén.lnk'))
                $l.TargetPath = Join-Path $base '.python\pythonw.exe'
                $l.Arguments = '-X utf8 "' + (Join-Path $base '.servidor\taller.py') + '" --despertar'
                $l.WorkingDirectory = $base
                $l.IconLocation = (Join-Path $base '.servidor\img\icono.ico') + ',0'
                $l.Description = 'Abre la hoja de tu Rubén (y lo despierta si estaba dormido)'
                $l.Save()
            }
        } catch { }

        # Si la página de turuben.cl está mirando, ella misma pasa a la hoja (de la misión 0 a la 1, en la misma pestaña): aquí
        # solo se trae su ventana al frente. Si no, la hoja se abre en una pestaña nueva, como siempre.
        $r = Avisar 'listo' "&puerto=$(($panel -split ':')[-1])&abre=1"
        if ($env:TALLER_NO_ABRIR -ne '1') {
            if ($r -match '"mirando":true') { try { (New-Object -ComObject WScript.Shell).AppActivate('Rubén') | Out-Null } catch { } }
            else { Start-Process "$panel/" }
        }
        Write-Host ''
        Write-Host 'Listo.' -ForegroundColor White -NoNewline
        Write-Host " Rubén se abrió en tu navegador ($panel). Si algún día no te contesta, toca «Rubén» en el escritorio: lo despierta."
        Write-Host 'Puedes cerrar esta ventana: todo lo demás se hace ahí.'
        Write-Host ''
    } catch {
        Avisar 'fallo' '' | Out-Null
        if ("$_" -ne 'parado') {
            Write-Host ''
            Write-Host "  Algo falló: $($_.Exception.Message)" -ForegroundColor Yellow
            Write-Host '  Vuelve a pegar la línea (no rompe nada). Si sigue, mándale a JP una foto de esta pantalla.' -ForegroundColor Yellow
            Write-Host ''
        }
    } finally {
        Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
    }
}

Instalar-ElTaller
