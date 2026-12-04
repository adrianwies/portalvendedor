-- LC GROUP | Alta corregida de vendedores (18 usuarios / 49 códigos).
-- Esquema: schema-current-2026-11-30.sql.
-- Fuentes: catálogo BD VENDEDORES.xlsx y descripciones Texto pegado(5).txt.
-- RETAIL y OFICINA son grupos comerciales, no cuentas de acceso.
-- Codex: generar PasswordHash para usuarios nuevos usando el mecanismo REAL del backend.
-- Contraseña temporal solicitada para DESARROLLO: UserName + '123'. No usar en producción.
-- No usar HASHBYTES ni almacenar contraseñas en texto plano. No imprimir hashes.
-- Ejecutar primero con @Apply=0; revisar conflictos. Luego @Apply=1 con hashes válidos.
-- No reasigna códigos, no desactiva cuentas existentes, no modifica ventas ni stock.
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
DECLARE @Apply bit = 0;
DECLARE @UpdateVerifiedDescriptions bit = 1;
DECLARE @ConfigureGroups bit = 1;
DECLARE @ActorUserName nvarchar(40) = N'admin'; -- Administrador REAL autorizado, verificar antes de aplicar grupos.
DROP TABLE IF EXISTS #UserSeed;
DROP TABLE IF EXISTS #CodeSeed;
DROP TABLE IF EXISTS #ResolvedUser;
CREATE TABLE #UserSeed (
 UserName nvarchar(40) COLLATE SQL_Latin1_General_CP1_CI_AS NOT NULL PRIMARY KEY,
 FirstName nvarchar(100) NOT NULL,
 LastName nvarchar(100) NULL,
 PrimaryCode varchar(30) COLLATE SQL_Latin1_General_CP1_CI_AS NOT NULL,
 PasswordHash nvarchar(200) NULL
);
CREATE TABLE #CodeSeed (
 SellerCode varchar(30) COLLATE SQL_Latin1_General_CP1_CI_AS NOT NULL PRIMARY KEY,
 UserName nvarchar(40) COLLATE SQL_Latin1_General_CP1_CI_AS NULL,
 GroupName nvarchar(120) COLLATE SQL_Latin1_General_CP1_CI_AS NULL,
 SellerName nvarchar(180) COLLATE SQL_Latin1_General_CP1_CI_AS NOT NULL,
 DescriptionVerified bit NOT NULL,
 CHECK ((UserName IS NOT NULL AND GroupName IS NULL) OR (UserName IS NULL AND GroupName IS NOT NULL))
);
CREATE TABLE #ResolvedUser (
 SeedUserName nvarchar(40) COLLATE SQL_Latin1_General_CP1_CI_AS NOT NULL PRIMARY KEY,
 ExistingUserId int NULL,
 MatchReason varchar(20) NULL,
 CandidateCount int NOT NULL
);
INSERT INTO #UserSeed (UserName,FirstName,LastName,PrimaryCode,PasswordHash) VALUES
(N'alejandra', N'Alejandra', N'Ponciano', N'C50', NULL),
(N'antonio', N'Antonio', N'Velasquez', N'D01', NULL),
(N'belizario', N'Belizario', N'Casanova', N'E65', NULL),
(N'david', N'David', N'Laos', N'D11', NULL),
(N'enrique', N'Enrique', N'Iturriaga', N'E21', NULL),
(N'german', N'German', N'Casanova', N'D08', NULL),
(N'jorge', N'Jorge', N'Cancho', N'E58', NULL),
(N'kevin', N'Kevin', N'Thorsen', N'E20', NULL),
(N'liliana', N'Liliana', N'Cotrina', N'D05', NULL),
(N'manuel', N'Manuel', N'Echevarria', N'E09', NULL),
(N'marisol', N'Marisol', N'Sihue', N'E17', NULL),
(N'patricia', N'Patricia', N'Fernandez', N'D06', NULL),
(N'richard', N'Richard', N'Eguizabal', N'E43', NULL),
(N'rommel', N'Rommel', N'Lares', N'E19', NULL),
(N'ronald', N'Ronald', N'Gudenschwager', N'E06', NULL),
(N'rosina', N'Rosina', N'Espino', N'E11', NULL),
(N'victor', N'Victor', N'Ormeño', N'D04', NULL),
(N'wilmer', N'Wilmer', N'Polo', N'D03', NULL);
INSERT INTO #CodeSeed (SellerCode,UserName,GroupName,SellerName,DescriptionVerified) VALUES
(N'C50', N'alejandra', NULL, N'ALEJANDRA PONCIANO', 0),
(N'E88', N'alejandra', NULL, N'LICORES - ALEJANDRA PONCIANO - ON TRADE', 1),
(N'E89', N'alejandra', NULL, N'ALIMENTOS - ALEJANDRA PONCIANO - ON TRADE', 1),
(N'D01', N'antonio', NULL, N'LIMPIEZA GLAX - ANTONIO VELASQUEZ', 1),
(N'E68', N'antonio', NULL, N'ALIMENTOS - ANTONIO VELASQUEZ - MAYORISTA', 1),
(N'E69', N'antonio', NULL, N'LIMPIEZA - ANTONIO VELASQUEZ - MAYORISTA', 1),
(N'E70', N'antonio', NULL, N'LICORES - ANTONIO VELASQUEZ - MAYORISTA', 1),
(N'E03', NULL, N'RETAIL', N'LI. SUP. SPSA', 1),
(N'E04', NULL, N'RETAIL', N'LI. SUP. TOTTUS', 1),
(N'E14', NULL, N'RETAIL', N'LI. SUP. CENCOSUD - CHRISTIAN BARRIOS', 1),
(N'E46', NULL, N'RETAIL', N'AL. SUP. CENCOSUD', 1),
(N'E60', NULL, N'RETAIL', N'LI. SODIMAC', 1),
(N'E65', N'belizario', NULL, N'LICORES - BELIZARIO CASANOVA - ON TRADE', 1),
(N'D11', N'david', NULL, N'LIMPIEZA BALL - DAVID LAOS CARRILLO', 1),
(N'D12', N'david', NULL, N'LIMPIEZA GLAX - DAVID LAOS CARRILLO', 1),
(N'E86', N'david', NULL, N'ALIMENTOS - DAVID LAOS CARRILLO', 1),
(N'E21', N'enrique', NULL, N'ENRIQUE ITURRIAGA', 0),
(N'E22', N'enrique', NULL, N'ENRIQUE ITURRIAGA', 0),
(N'D08', N'german', NULL, N'GERMAN CASANOVA', 0),
(N'E12', N'german', NULL, N'ALIMENTOS - GERMAN CASANOVA', 1),
(N'E13', N'german', NULL, N'LICORES - GERMAN CASANOVA - MAYORISTA', 1),
(N'E55', N'german', NULL, N'CRISTALERIA - GERMAN CASANOVA', 1),
(N'E58', N'jorge', NULL, N'OF. JORGE CANCHO', 1),
(N'E20', N'kevin', NULL, N'KEVIN THORSEN', 0),
(N'E32', N'kevin', NULL, N'KEVIN THORSEN', 0),
(N'D05', N'liliana', NULL, N'LILIANA COTRINA', 0),
(N'E09', N'manuel', NULL, N'LICORES - MANUEL ECHEVARRIA-PROV. NORTE', 1),
(N'E10', N'manuel', NULL, N'LICORES - MANUEL ECHEVARRIA-PROV. SUR', 1),
(N'E18', N'manuel', NULL, N'LICORES MY LIMA - MANUEL', 1),
(N'E28', N'manuel', NULL, N'ALIMENTOS - MANUEL ECH - PROVINCIA', 1),
(N'E17', N'marisol', NULL, N'LICORES - MARISOL - ON TRADE', 1),
(N'E30', N'marisol', NULL, N'ALIMENTOS -  MARISOL SIHUE - ON TRADE', 1),
(N'E01', NULL, N'OFICINA', N'OFICINA', 1),
(N'E62', NULL, N'OFICINA', N'OF. SR. LUCIO - JACKY', 1),
(N'D06', N'patricia', NULL, N'LIMPIEZA GLAX -  PATRICIA FERNANDEZ', 1),
(N'E43', N'richard', NULL, N'RICHARD EGUIZABAL', 0),
(N'E44', N'richard', NULL, N'RICHARD EGUIZABAL', 0),
(N'E19', N'rommel', NULL, N'LICORES - ROMELL -  ON TRADE', 1),
(N'E31', N'rommel', NULL, N'ALIMENTOS - ROMMELL - ON TRADE', 1),
(N'E06', N'ronald', NULL, N'RONALD GUDENSCHWAGER', 0),
(N'E39', N'ronald', NULL, N'RONALD GUDENSCHWAGER', 0),
(N'E11', N'rosina', NULL, N'ROSINA ESPINO', 0),
(N'E33', N'rosina', NULL, N'ROSINA ESPINO', 0),
(N'D04', N'victor', NULL, N'LIMPIEZA GLAX -  VICTOR ORMEÑO', 1),
(N'E78', N'victor', NULL, N'ALIMENTOS - VICTOR ORMEÑO', 1),
(N'E85', N'victor', NULL, N'LIMPIEZA  - VICTOR ORMEÑO - MAYORISTA', 1),
(N'D03', N'wilmer', NULL, N'WILMER POLO', 0),
(N'E90', N'wilmer', NULL, N'LIMPIEZA - WILMER POLO', 1),
(N'E91', N'wilmer', NULL, N'ALIMENTOS - WILMER POLO', 1);

-- E24 y '1' no se importan: no pertenecen al catálogo actual.
-- 35 descripciones detalladas verificadas en texto original; 14 nombres del catálogo.
-- Para los 14 nombres sin descripción histórica, no se sobreescribe Name existente.
IF OBJECT_ID('dbo.Users','U') IS NULL OR OBJECT_ID('dbo.Sellers','U') IS NULL
 OR OBJECT_ID('dbo.UserSellerCodes','U') IS NULL
 OR OBJECT_ID('dbo.SalesTrackingGroups','U') IS NULL OR OBJECT_ID('dbo.SalesTrackingGroupCodes','U') IS NULL
 THROW 51000,'Esquema destino incompatible.',1;
IF EXISTS (SELECT 1 FROM #UserSeed s WHERE NOT EXISTS (SELECT 1 FROM #CodeSeed c WHERE c.UserName=s.UserName AND c.SellerCode=s.PrimaryCode))
 THROW 51001,'Código principal inválido en los datos de importación.',1;

;WITH CandidateIds AS (
 SELECT s.UserName SeedUserName,u.Id,'UserName' MatchReason FROM #UserSeed s JOIN dbo.Users u ON u.NormalizedUserName=UPPER(s.UserName)
 UNION
 SELECT s.UserName,u.Id,'PrimaryCode' FROM #UserSeed s JOIN dbo.Users u ON u.SellerCode=s.PrimaryCode
 UNION
 SELECT DISTINCT s.UserName,u.Id,'AssignedCode' FROM #UserSeed s JOIN #CodeSeed c ON c.UserName=s.UserName JOIN dbo.UserSellerCodes m ON m.SellerCode=c.SellerCode JOIN dbo.Users u ON u.Id=m.UserId
 UNION
 SELECT s.UserName,u.Id,'FullName' FROM #UserSeed s JOIN dbo.Users u ON NULLIF(LTRIM(RTRIM(ISNULL(u.FirstName,''))),'') IS NOT NULL
  AND UPPER(REPLACE(REPLACE(CONCAT(ISNULL(u.FirstName,''),ISNULL(u.LastName,'')),' ',''),'-',''))=UPPER(REPLACE(REPLACE(CONCAT(s.FirstName,ISNULL(s.LastName,'')),' ',''),'-',''))
), DistinctCandidates AS (SELECT DISTINCT SeedUserName,Id FROM CandidateIds), Counts AS (
 SELECT s.UserName SeedUserName,COUNT(d.Id) CandidateCount,MIN(d.Id) CandidateId FROM #UserSeed s LEFT JOIN DistinctCandidates d ON d.SeedUserName=s.UserName GROUP BY s.UserName
)
INSERT #ResolvedUser(SeedUserName,ExistingUserId,MatchReason,CandidateCount)
SELECT c.SeedUserName,CASE WHEN c.CandidateCount=1 THEN c.CandidateId END,
 CASE WHEN c.CandidateCount=1 THEN (SELECT TOP 1 x.MatchReason FROM CandidateIds x WHERE x.SeedUserName=c.SeedUserName AND x.Id=c.CandidateId ORDER BY CASE x.MatchReason WHEN 'UserName' THEN 1 WHEN 'PrimaryCode' THEN 2 WHEN 'AssignedCode' THEN 3 ELSE 4 END) END,c.CandidateCount
FROM Counts c;

-- Vista previa: sin hashes. Los grupos no tienen usuario propuesto.
SELECT c.SellerCode,c.SellerName AS DescripcionFuente,c.DescriptionVerified,
 v.Name AS DescripcionActual,c.UserName AS UsuarioPropuesto,c.GroupName AS GrupoPropuesto,
 CASE WHEN v.Code IS NULL THEN 'Crear código' WHEN v.Active=0 THEN 'Inactivo: revisar' ELSE 'Existente' END AS EstadoCodigo,
 CASE WHEN c.UserName IS NULL THEN 'Sin cuenta propia' WHEN u.Id IS NULL THEN 'Crear usuario' ELSE 'Usuario existente' END AS EstadoUsuario
FROM #CodeSeed c LEFT JOIN dbo.Sellers v ON v.Code=c.SellerCode
 LEFT JOIN #ResolvedUser ru ON ru.SeedUserName=c.UserName LEFT JOIN dbo.Users u ON u.Id=ru.ExistingUserId
ORDER BY COALESCE(c.UserName,c.GroupName),c.SellerCode;
SELECT s.UserName AS UsuarioCatalogo,u.UserName AS UsuarioExistente,r.MatchReason,r.CandidateCount,
 CASE WHEN r.CandidateCount>1 THEN 'Conflicto: múltiples personas candidatas' WHEN r.ExistingUserId IS NOT NULL THEN 'Persona existente' ELSE 'Crear usuario' END Estado
FROM #UserSeed s JOIN #ResolvedUser r ON r.SeedUserName=s.UserName LEFT JOIN dbo.Users u ON u.Id=r.ExistingUserId ORDER BY s.UserName;
SELECT DISTINCT c.SellerCode,c.UserName AS UsuarioPropuesto,c.GroupName,u.UserName AS PropietarioActual
FROM #CodeSeed c JOIN dbo.Users u ON u.SellerCode=c.SellerCode
 OR EXISTS (SELECT 1 FROM dbo.UserSellerCodes m WHERE m.UserId=u.Id AND m.SellerCode=c.SellerCode)
WHERE c.UserName IS NULL OR u.NormalizedUserName<>UPPER(c.UserName);
SELECT c.SellerCode,c.GroupName AS GrupoPropuesto,g.Name AS GrupoActual
FROM #CodeSeed c JOIN dbo.SalesTrackingGroupCodes m ON m.SellerCode=c.SellerCode
JOIN dbo.SalesTrackingGroups g ON g.Id=m.GroupId
WHERE c.GroupName IS NOT NULL AND g.Name<>c.GroupName;
SELECT UserName,Role,Active FROM dbo.Users WHERE NormalizedUserName IN ('AUTOSERVICIOS','RETAIL','OFICINA');
SELECT Id,Name,GroupType,Active FROM dbo.SalesTrackingGroups WHERE GroupType='Retail' OR Name IN (N'RETAIL',N'OFICINA',N'AUTOSERVICIOS');
SELECT
 (SELECT COUNT(*) FROM #UserSeed) UsuariosCatalogo,
 (SELECT COUNT(*) FROM #ResolvedUser WHERE ExistingUserId IS NOT NULL) PersonasExistentes,
 (SELECT COUNT(*) FROM #ResolvedUser WHERE CandidateCount=0) UsuariosNuevos,
 (SELECT COUNT(*) FROM #ResolvedUser WHERE CandidateCount>1) ConflictosPersona,
 (SELECT COUNT(*) FROM #CodeSeed) CodigosCatalogo,
 (SELECT COUNT(*) FROM #CodeSeed c WHERE NOT EXISTS(SELECT 1 FROM dbo.Sellers v WHERE v.Code=c.SellerCode)) CodigosNuevos,
 (SELECT COUNT(*) FROM #CodeSeed c JOIN dbo.Sellers v ON v.Code=c.SellerCode WHERE v.Active=1) CodigosExistentesActivos,
 (SELECT COUNT(*) FROM #CodeSeed c JOIN dbo.Sellers v ON v.Code=c.SellerCode WHERE v.Active=0) CodigosInactivos,
 (SELECT COUNT(*) FROM #CodeSeed c JOIN dbo.Sellers v ON v.Code=c.SellerCode WHERE c.DescriptionVerified=1 AND (v.Name COLLATE Latin1_General_100_BIN2<>c.SellerName COLLATE Latin1_General_100_BIN2 OR DATALENGTH(v.Name)<>DATALENGTH(c.SellerName))) DescripcionesActualizar,
 (SELECT COUNT(*) FROM #CodeSeed WHERE UserName IS NOT NULL) AsignacionesPersonalesCatalogo,
 (SELECT COUNT(*) FROM #CodeSeed c LEFT JOIN #ResolvedUser r ON r.SeedUserName=c.UserName WHERE c.UserName IS NOT NULL AND (r.ExistingUserId IS NULL OR NOT EXISTS(SELECT 1 FROM dbo.UserSellerCodes m WHERE m.UserId=r.ExistingUserId AND m.SellerCode=c.SellerCode))) AsignacionesPersonalesFaltantes,
 (SELECT COUNT(*) FROM #CodeSeed c JOIN dbo.Users u ON u.SellerCode=c.SellerCode OR EXISTS(SELECT 1 FROM dbo.UserSellerCodes m WHERE m.UserId=u.Id AND m.SellerCode=c.SellerCode) LEFT JOIN #ResolvedUser r ON r.SeedUserName=c.UserName WHERE c.UserName IS NOT NULL AND (r.ExistingUserId IS NULL OR u.Id<>r.ExistingUserId)) ConflictosAsignacionPersonal,
 (SELECT COUNT(*) FROM (VALUES(N'RETAIL'),(N'OFICINA')) x(Name) WHERE NOT EXISTS(SELECT 1 FROM dbo.SalesTrackingGroups g WHERE g.Name=x.Name)) GruposNuevos,
 (SELECT COUNT(*) FROM #CodeSeed WHERE GroupName IS NOT NULL) AsignacionesGrupoCatalogo,
 (SELECT COUNT(*) FROM #CodeSeed c WHERE c.GroupName IS NOT NULL AND NOT EXISTS(SELECT 1 FROM dbo.SalesTrackingGroupCodes m WHERE m.SellerCode=c.SellerCode)) AsignacionesGrupoFaltantes,
 (SELECT COUNT(*) FROM #CodeSeed c JOIN dbo.SalesTrackingGroupCodes m ON m.SellerCode=c.SellerCode JOIN dbo.SalesTrackingGroups g ON g.Id=m.GroupId WHERE c.GroupName IS NOT NULL AND g.Name<>c.GroupName) ConflictosAsignacionGrupo;

-- Fin físico: solo validación.
DROP TABLE IF EXISTS #ResolvedUser;
DROP TABLE IF EXISTS #UserSeed;
DROP TABLE IF EXISTS #CodeSeed;
