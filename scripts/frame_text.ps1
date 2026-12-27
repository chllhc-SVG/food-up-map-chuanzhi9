# Windows PowerShell 5.1 / Windows OCR. Only PNG bytes from stdin, no paths or user code.
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.DataWriter, Windows.Foundation, ContentType=WindowsRuntime]

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Wait-MapWinRtResult($operation, [type]$type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
    return $task.GetAwaiter().GetResult()
}

$language = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages |
    Where-Object { $_.LanguageTag -like "zh-Hans*" -or $_.LanguageTag -eq "zh-CN" } |
    Select-Object -First 1
if (-not $language) { throw "No zh-Hans OCR language installed" }
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
$frames = [Console]::In.ReadToEnd().Split([char]10)
$out = @()
foreach ($item in $frames) {
    if (!$item.Trim()) { continue }
    $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    $writer = New-Object Windows.Storage.Streams.DataWriter($stream)
    $bitmap = $null
    try {
        $writer.WriteBytes([Convert]::FromBase64String($item))
        $null = Wait-MapWinRtResult $writer.StoreAsync() ([uint32])
        $stream.Seek(0)
        $decoder = Wait-MapWinRtResult ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap = Wait-MapWinRtResult ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $read = Wait-MapWinRtResult ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        $out += [string]$read.Text
    } finally {
        if ($bitmap) { $bitmap.Dispose() }
        $writer.Dispose()
        $stream.Dispose()
    }
}
[Console]::Write((ConvertTo-Json -InputObject $out -Compress))
