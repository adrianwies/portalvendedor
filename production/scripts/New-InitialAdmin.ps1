[CmdletBinding(SupportsShouldProcess, ConfirmImpact='High')]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$UserName,
    [SecureString]$Password,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string]$ServerInstance,
    [ValidateNotNullOrEmpty()][string]$Database='LCGroup'
)

$ErrorActionPreference='Stop'
$normalizedUserName=$UserName.Trim()
if($normalizedUserName.Length -lt 3 -or $normalizedUserName.Length -gt 40){
    throw 'El nombre de usuario, sin espacios exteriores, debe tener entre 3 y 40 caracteres.'
}

$target="$ServerInstance/$Database/$normalizedUserName"
if(-not $PSCmdlet.ShouldProcess($target,'Crear el administrador inicial real')){return}

$ownsPassword=$false
if($null -eq $Password){$Password=Read-Host 'Contraseña del administrador inicial' -AsSecureString;$ownsPassword=$true}
if($null -eq $Password){throw 'No se proporcionó una contraseña.'}

Add-Type -AssemblyName System.Data
$passwordChars=$null
$passwordBytes=$null
$salt=$null
$derivedBytes=$null
$derive=$null
$rng=$null
$bstr=[IntPtr]::Zero
$connection=$null
$transaction=$null

try{
    # No crea un System.String con la contraseña; los buffers temporales se borran en finally.
    $bstr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($Password)
    $passwordLength=[int]([Runtime.InteropServices.Marshal]::ReadInt32($bstr,-4) / 2)
    if($passwordLength -lt 12){throw 'La contraseña inicial debe tener al menos 12 caracteres.'}

    $passwordChars=New-Object char[] $passwordLength
    for($i=0;$i -lt $passwordLength;$i++){
        $passwordChars[$i]=[char][Runtime.InteropServices.Marshal]::ReadInt16($bstr,$i*2)
    }
    $passwordBytes=[Text.Encoding]::UTF8.GetBytes($passwordChars)

    $salt=New-Object byte[] 16
    $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($salt)
    $derive=[Security.Cryptography.Rfc2898DeriveBytes]::new(
        $passwordBytes,
        $salt,
        210000,
        [Security.Cryptography.HashAlgorithmName]::SHA256
    )
    $derivedBytes=$derive.GetBytes(32)
    $passwordHash=([Convert]::ToBase64String($salt))+'.'+([Convert]::ToBase64String($derivedBytes))

    # SqlConnectionStringBuilder hace que DataSource use exactamente ServerInstance.
    $builder=[System.Data.SqlClient.SqlConnectionStringBuilder]::new()
    $builder['Data Source']=$ServerInstance
    $builder['Initial Catalog']=$Database
    $builder['Integrated Security']=$true
    $builder['Encrypt']=$true
    $builder['TrustServerCertificate']=$false
    $builder['Network Library']='dbmssocn'
    $builder['Application Name']='LCGroup Initial Admin'
    $builder['Connect Timeout']=15

    $connection=[System.Data.SqlClient.SqlConnection]::new($builder.ConnectionString)
    try{$connection.Open()}
    catch{
        $certificateHost=($ServerInstance -split '\\',2)[0]
        throw ([System.InvalidOperationException]::new(
            "No se pudo establecer una conexión TLS validada con '$ServerInstance/$Database'. Compruebe que SQL Server Express presenta un certificado confiable cuyo nombre coincide con '$certificateHost'. Detalle: $($_.Exception.Message)",
            $_.Exception
        ))
    }

    $encryptionCommand=$connection.CreateCommand()
    try{
        $encryptionCommand.CommandText='SELECT encrypt_option FROM sys.dm_exec_connections WHERE session_id=@@SPID;'
        $encryptOption=[Convert]::ToString($encryptionCommand.ExecuteScalar(),[Globalization.CultureInfo]::InvariantCulture)
        if($encryptOption -ne 'TRUE'){
            throw "SQL Server informó encrypt_option='$encryptOption'; se canceló la creación del usuario."
        }
    }
    finally{$encryptionCommand.Dispose()}

    $transaction=$connection.BeginTransaction([Data.IsolationLevel]::Serializable)
    $command=$connection.CreateCommand()
    try{
        $command.Transaction=$transaction
        $command.CommandText=@'
IF OBJECT_ID(N'dbo.Users',N'U') IS NULL
    THROW 51051,'No existe dbo.Users; ejecute primero las migraciones.',1;
IF EXISTS(SELECT TOP(1) 1 FROM dbo.Users WITH(TABLOCKX,HOLDLOCK))
    THROW 51050,'Ya existen usuarios; cree administradores adicionales desde la aplicación.',1;
INSERT dbo.Users(UserName,PasswordHash,Role,Active)
VALUES(@user,@hash,'Admin',1);
'@
        $null=$command.Parameters.Add('@user',[Data.SqlDbType]::NVarChar,40)
        $command.Parameters['@user'].Value=$normalizedUserName
        $null=$command.Parameters.Add('@hash',[Data.SqlDbType]::NVarChar,200)
        $command.Parameters['@hash'].Value=$passwordHash
        $affected=$command.ExecuteNonQuery()
        if($affected -ne 1){throw "SQL Server informó $affected filas afectadas; se canceló la operación."}
        $transaction.Commit()
        $transaction.Dispose()
        $transaction=$null
    }
    catch{
        if($null -ne $transaction){$transaction.Rollback();$transaction.Dispose();$transaction=$null}
        $sqlException=$_.Exception
        while($null -ne $sqlException.InnerException -and $sqlException -isnot [Data.SqlClient.SqlException]){
            $sqlException=$sqlException.InnerException
        }
        if($sqlException -is [Data.SqlClient.SqlException] -and $sqlException.Number -eq 51050){
            throw 'No se creó el administrador inicial porque dbo.Users ya contiene uno o más usuarios.'
        }
        throw
    }
    finally{$command.Dispose()}

    Write-Host 'Administrador inicial creado mediante una conexión TLS validada. No se insertaron datos demostrativos.' -ForegroundColor Green
}
finally{
    if($null -ne $transaction){try{$transaction.Rollback()}catch{};$transaction.Dispose()}
    if($null -ne $connection){$connection.Dispose()}
    if($null -ne $derive){$derive.Dispose()}
    if($null -ne $rng){$rng.Dispose()}
    if($null -ne $passwordChars){[Array]::Clear($passwordChars,0,$passwordChars.Length)}
    if($null -ne $passwordBytes){[Array]::Clear($passwordBytes,0,$passwordBytes.Length)}
    if($null -ne $derivedBytes){[Array]::Clear($derivedBytes,0,$derivedBytes.Length)}
    if($null -ne $salt){[Array]::Clear($salt,0,$salt.Length)}
    if($bstr -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)}
    if($ownsPassword -and $null -ne $Password){$Password.Dispose()}
    $passwordHash=$null
}
