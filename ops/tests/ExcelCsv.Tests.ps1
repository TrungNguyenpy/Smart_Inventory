# Suite ExcelCsv (3.5.5a): kiem file CSV UTF-8 hoac Unicode Text (.txt, H4) do Excel luu ra, tren moi truong thu nghiem dung mot lan (khong dung toi smartinv_dev).
# CHI dang ky khi dat bien moi truong SI_EXCEL_DIR, nen khong tinh vao lan chay Test-All mac dinh va khong bi SKIP. Chi dung ky tu ASCII.
#   $env:SI_EXCEL_DIR = 'C:\temp\excel-check'
#   .\ops\Test-All.ps1 -Suite ExcelCsv -SkipBuild
#   Remove-Item Env:SI_EXCEL_DIR
if ($env:SI_EXCEL_DIR) {
    Register-Suite -Name 'ExcelCsv' -Kind 'Api' -Order 87 -Description 'File luu tu Excel: skus va openings (.txt hoac .csv) trong SI_EXCEL_DIR' -Body {
        function Read-ExcelFile {
            param([string]$Name)
            # Uu tien .txt (Unicode Text) roi den .csv (CSV UTF-8)
            $path = Join-Path $env:SI_EXCEL_DIR ($Name + '.txt')
            if (-not (Test-Path $path)) { $path = Join-Path $env:SI_EXCEL_DIR ($Name + '.csv') }
            Assert-True (Test-Path $path) ('khong thay file ' + $Name + '.txt hoac ' + $Name + '.csv trong ' + $env:SI_EXCEL_DIR)
            $bytes = [IO.File]::ReadAllBytes($path)
            $encoding = [Text.Encoding]::UTF8
            if (($bytes.Length -ge 2) -and ($bytes[0] -eq 0xFF) -and ($bytes[1] -eq 0xFE)) { $encoding = [Text.Encoding]::Unicode }
            $head = $encoding.GetString($bytes, 0, [Math]::Min(400, $bytes.Length))
            Write-Host ('       ' + (Split-Path $path -Leaf) + ': ' + $bytes.Length + ' byte, ' + $encoding.WebName + ', dong dau: ' + ($head -split "`r?`n")[0])
            return , $bytes
        }
        function Assert-Valid {
            param($Response, [string]$What)
            Assert-Status $Response @(200, 422) $What
            if (($Response.Status -ne 200) -or ($Response.Body.valid -ne $true)) {
                foreach ($e in @($Response.Body.errors)) { Write-Host ('       dong ' + $e.row + ', cot ' + $e.field + ': ' + $e.message) }
                Assert-True $false ($What + ': file co loi, xem cac dong tren')
            }
        }

        Test-Case 'skus: xem truoc hop le, ghi 2 SKU, ten tieng Viet giu nguyen' -NeedsDb {
            $tok = (Get-Actor 'MANAGER').Token
            $bytes = Read-ExcelFile 'skus'
            Assert-Valid (Invoke-Upload '/api/imports/skus/preview' '' $tok -Bytes $bytes) 'xem truoc skus'
            $r = Invoke-Upload '/api/imports/skus' '' $tok -Bytes $bytes
            Assert-Status $r @(201) 'ghi skus'
            Assert-Equal 2 $r.Body.created 'so SKU tao'
            $names = @{
                'EXCEL-SUA'   = 'S' + [char]0x1EEF + 'a t' + [char]0x01B0 + [char]0x01A1 + 'i (lo' + [char]0x1EA1 + 'i 1)'
                'EXCEL-DUONG' = '' + [char]0x0110 + [char]0x01B0 + [char]0x1EDD + 'ng, m' + [char]0x00ED + 'a'
            }
            foreach ($code in $names.Keys) {
                $hex = -join ([Text.Encoding]::UTF8.GetBytes($names[$code]) | ForEach-Object { $_.ToString('x2') })
                Assert-Equal $hex (Get-DbScalar ("SELECT encode(convert_to(name, 'UTF8'), 'hex') FROM skus WHERE code = '" + $code + "'")) ('ten ' + $code)
            }
        }

        Test-Case 'openings: xem truoc hop le roi ghi, ton EXCEL-SUA = 18000 va EXCEL-DUONG = 5000' -NeedsDb {
            $tok = (Get-Actor 'MANAGER').Token
            $bytes = Read-ExcelFile 'openings'
            Assert-Valid (Invoke-Upload '/api/imports/openings/preview' '' $tok -Bytes $bytes) 'xem truoc openings'
            $r = Invoke-Upload '/api/imports/openings' '' $tok -Fields @{ requestId = [guid]::NewGuid().ToString() } -Bytes $bytes
            Assert-Status $r @(201) 'ghi openings'
            foreach ($x in @(@('EXCEL-SUA', 18000), @('EXCEL-DUONG', 5000))) {
                Assert-Equal $x[1] (Get-DbScalar ("SELECT coalesce(sum(b.quantity), 0) FROM stock_balances b JOIN skus s ON s.id = b.sku_id WHERE s.code = '" + $x[0] + "'")) ('ton ' + $x[0])
            }
        }
    }
}
