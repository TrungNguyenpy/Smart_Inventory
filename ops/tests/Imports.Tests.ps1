# Suite Imports (3.5.4b): import CSV danh muc va ton dau qua HTTP multipart. Chi dung ky tu ASCII (PowerShell 5.1).
# BOM, dau cham phay, o co dau phay, dao phieu va chay dong thoi duoc kiem o ImportParserTest va ImportApiIT.
Register-Suite -Name 'Imports' -Kind 'Api' -Order 87 -Description 'Import CSV: phan quyen, xem truoc, ghi nguyen khoi, gui lai, trung ton dau, file qua lon' -Body {
    $ctx = $global:SiCtx

    function New-Prefix {
        param([string]$P)
        return (New-UniqueName $P).ToUpperInvariant()
    }
    function Get-SkuCount {
        param([string]$Prefix)
        return [int](Get-DbScalar ("SELECT count(*) FROM skus WHERE code LIKE '" + $Prefix + "%'"))
    }
    function Get-Balance {
        param([string]$Code)
        return [long](Get-DbScalar ("SELECT coalesce(sum(b.quantity), 0) FROM stock_balances b JOIN skus s ON s.id = b.sku_id WHERE s.code = '" + $Code + "'"))
    }
    function New-CatalogCsv {
        param([string]$Prefix)
        return "code,name,baseUnit,trackExpiry,unit1Code,unit1Factor`n$Prefix-A,Sua,ml,false,thung,12000`n$Prefix-B,Duong,g,false,,`n"
    }

    Test-Case 'import: STAFF bi 403 va khong token bi 401, ke ca xem truoc' {
        $tok = (Get-Actor 'STAFF').Token
        foreach ($p in @('/api/imports/skus', '/api/imports/skus/preview', '/api/imports/openings', '/api/imports/openings/preview')) {
            Assert-Problem (Invoke-Upload $p "code`nX`n" $tok) 403 'FORBIDDEN' ('STAFF ' + $p)
            Assert-Problem (Invoke-Upload $p "code`nX`n" '') 401 'UNAUTHENTICATED' ('khong token ' + $p)
        }
    }

    Test-Case 'import danh muc: xem truoc khong ghi, ghi 201, gui lai 409 SKU_CODE_TAKEN' -NeedsDb {
        $tok = (Get-Actor 'MANAGER').Token
        $p = New-Prefix 'imc'
        $csv = New-CatalogCsv $p
        $pre = Invoke-Upload '/api/imports/skus/preview' $csv $tok
        Assert-Status $pre @(200) 'xem truoc'
        Assert-True ($pre.Body.valid -eq $true) 'valid'
        Assert-Equal 0 (Get-SkuCount $p) 'xem truoc khong ghi'
        $r = Invoke-Upload '/api/imports/skus' $csv $tok
        Assert-Status $r @(201) 'ghi'
        Assert-Equal 2 $r.Body.created 'created'
        Assert-Equal 2 (Get-SkuCount $p) 'so SKU'
        $again = Invoke-Upload '/api/imports/skus' $csv $tok
        Assert-Problem $again 409 'SKU_CODE_TAKEN' 'gui lai'
        Assert-Equal 2 $again.Body.errors[0].row 'dong loi dau'
        Assert-Equal 2 (Get-SkuCount $p) 'khong tao them'
    }

    Test-Case 'import danh muc: mot dong sai thi khong ghi gi' -NeedsDb {
        $tok = (Get-Actor 'MANAGER').Token
        $p = New-Prefix 'imb'
        $csv = "code,name,baseUnit,trackExpiry`n$p-A,Tot,ml,false`n$p-B,=1+1,kg,false`n"
        $r = Invoke-Upload '/api/imports/skus' $csv $tok
        Assert-Problem $r 422 'VALIDATION_FAILED' 'dong sai'
        Assert-Equal 3 $r.Body.errors[0].row 'dong loi'
        Assert-Equal 0 (Get-SkuCount $p) 'khong ghi gi'
    }

    Test-Case 'import ton dau: ghi 201, gui lai 200, requestId moi bi 409 OPENING_EXISTS va ton khong nhan doi' -NeedsDb {
        $tok = (Get-Actor 'MANAGER').Token
        $p = New-Prefix 'imo'
        Assert-Status (Invoke-Upload '/api/imports/skus' (New-CatalogCsv $p) $tok) @(201) 'tao SKU'
        $csv = "skuCode;unitCode;quantity`n$p-A;thung;2`n$p-B;g;500`n"
        $pre = Invoke-Upload '/api/imports/openings/preview' $csv $tok
        Assert-True ($pre.Body.valid -eq $true) 'xem truoc hop le'
        Assert-Equal 0 (Get-Balance "$p-A") 'xem truoc khong ghi'
        $fields = @{ requestId = [guid]::NewGuid().ToString() }
        $r = Invoke-Upload '/api/imports/openings' $csv $tok $fields
        Assert-Status $r @(201) 'ghi'
        Assert-Equal ('/api/documents/' + $r.Body.documentId) $r.Headers['location'] 'Location'
        Assert-Equal 24000 (Get-Balance "$p-A") 'ton A'
        Assert-Equal 500 (Get-Balance "$p-B") 'ton B'
        $replay = Invoke-Upload '/api/imports/openings' $csv $tok $fields
        Assert-Status $replay @(200) 'gui lai'
        Assert-Equal 'true' $replay.Headers['idempotent-replayed'] 'header'
        Assert-Equal $r.Body.documentId $replay.Body.documentId 'cung phieu'
        $again = Invoke-Upload '/api/imports/openings' $csv $tok @{ requestId = [guid]::NewGuid().ToString() }
        Assert-Problem $again 409 'OPENING_EXISTS' 'trung ton dau'
        Assert-Equal 24000 (Get-Balance "$p-A") 'ton khong nhan doi'
    }

    Test-Case 'import ton dau: ma la, o trong va cong thuc bi 422, khong tao phieu' -NeedsDb {
        $tok = (Get-Actor 'MANAGER').Token
        $before = [int](Get-DbScalar "SELECT count(*) FROM documents")
        $csv = "skuCode,unitCode,quantity`nKHONG-CO,ml,1`n=A1,ml,1`nKHONG-CO,,1`n"
        $r = Invoke-Upload '/api/imports/openings' $csv $tok @{ requestId = [guid]::NewGuid().ToString() }
        Assert-Problem $r 422 'VALIDATION_FAILED' 'file loi'
        foreach ($row in 2, 3, 4) {
            Assert-True (@($r.Body.errors | Where-Object { $_.row -eq $row }).Count -ge 1) ('thieu loi dong ' + $row)
        }
        Assert-Equal $before ([int](Get-DbScalar "SELECT count(*) FROM documents")) 'khong tao phieu'
    }

    Test-Case 'import: file tren 1 MB bi 413 FILE_TOO_LARGE' {
        $csv = "skuCode,unitCode,quantity`n" + (' ' * (1024 * 1024 + 10))
        Assert-Problem (Invoke-Upload '/api/imports/openings/preview' $csv (Get-Actor 'MANAGER').Token) 413 'FILE_TOO_LARGE' 'file lon'
    }

    Test-Case 'import: Unicode Text cua Excel (UTF-16, phan cach tab) ghi dung ten tieng Viet (H4)' -NeedsDb {
        $tok = (Get-Actor 'MANAGER').Token
        $p = New-Prefix 'imu'
        $name = 'S' + [char]0x1EEF + 'a t' + [char]0x01B0 + [char]0x01A1 + 'i'
        $text = "code`tname`tbaseUnit`ttrackExpiry`r`n$p-A`t$name`tml`tfalse`r`n"
        $bytes = [byte[]](@([Text.Encoding]::Unicode.GetPreamble()) + @([Text.Encoding]::Unicode.GetBytes($text)))
        $r = Invoke-Upload '/api/imports/skus' '' $tok -Bytes $bytes
        Assert-Status $r @(201) 'ghi'
        $hex = -join ([Text.Encoding]::UTF8.GetBytes($name) | ForEach-Object { $_.ToString('x2') })
        Assert-Equal $hex (Get-DbScalar ("SELECT encode(convert_to(name, 'UTF8'), 'hex') FROM skus WHERE code = '" + $p + "-A'")) 'ten luu dung'
    }
}
