import { useEffect, useState } from "react";
import {
  Bell,
  Info,
  Database,
  FileText,
  Layers3,
  LockKeyhole,
  MonitorSmartphone,
  Palette,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  UsersRound,
  AppWindow,
  BadgeCheck,
  Boxes,
  ChevronRight,
  CircleX,
  ClipboardCheck,
  Clock3,
  Coins,
  Mail,
  PackageCheck,
  ShoppingCart,
  Smartphone,
  Laptop,
  TabletSmartphone,
  PauseCircle,
  MoreVertical,
  Search,
  BellRing,
  Eye,
  LogOut,
  Pencil,
  Trash2,
  CheckCircle2,
  Sun,
  Moon,
  Monitor,
  RotateCcw,
  Check,
  Volume2,
  VolumeX,
  type LucideIcon,
} from "lucide-react";
import "./settings-module.css";
import "./push-privacy.css";
import "./settings-security.css";
import { BackupMaintenance } from "./BackupMaintenance";
import { RetailSettingsPanel } from "./RetailSettingsPanel";
import { CommercialHistoricalSettings } from "./CommercialHistoricalSettings";
import { CommercialTrackingLayout } from "./CommercialTrackingLayout";
import { CommercialPortfolio } from "./CommercialPortfolio";
import {
  getThemePreference,
  setThemePreference,
  type ThemePreference,
} from "./theme";
type Device = {
  id: number;
  name: string;
  platform: string;
  active: boolean;
  continueAfterLogout: boolean;
  showDetailsOnLock: boolean;
  createdAt: string;
  lastSeenAt: string;
};
type Preference = { category: string; appEnabled: boolean; deviceEnabled: boolean };
export type SettingsSection =
  | "account"
  | "preferences"
  | "appearance"
  | "notifications"
  | "devices"
  | "privacy"
  | "security"
  | "integrations"
  | "parameters"
  | "portfolio"
  | "tracking-layout"
  | "historical-sales"
  | "maintenance"
  | "about";
const settingsSections: {
  id: SettingsSection;
  icon: string;
  title: string;
  description: string;
  tone: string;
}[] = [
  {
    id: "account",
    icon: "CU",
    title: "Mi cuenta",
    description: "Consulta la información vinculada a tu cuenta.",
    tone: "blue",
  },
  {
    id: "notifications",
    icon: "NO",
    title: "Notificaciones",
    description: "Elige qué avisos recibir y cómo recibirlos.",
    tone: "amber",
  },
  {
    id: "devices",
    icon: "DI",
    title: "Dispositivos",
    description: "Administra los equipos autorizados para alertas.",
    tone: "violet",
  },
  {
    id: "preferences",
    icon: "PF",
    title: "Preferencias de la aplicación",
    description: "Ajusta el comportamiento y la densidad general.",
    tone: "green",
  },
  {
    id: "appearance",
    icon: "AP",
    title: "Apariencia",
    description: "Personaliza el tema y la densidad de la interfaz.",
    tone: "rose",
  },
  {
    id: "privacy",
    icon: "PR",
    title: "Privacidad",
    description: "Define cómo se muestra tu información y cómo se registra la actividad en la aplicación.",
    tone: "violet",
  },
  {
    id: "security",
    icon: "SE",
    title: "Seguridad",
    description: "Revisa la protección y cierra tu sesión actual.",
    tone: "cyan",
  },
  {
    id: "integrations",
    icon: "IN",
    title: "Integraciones",
    description: "Consulta las conexiones activas del sistema.",
    tone: "cyan",
  },
  {
    id: "parameters",
    icon: "PA",
    title: "Configuración Retail",
    description: "Formatos, productos, equivalencias, clientes y locales Retail.",
    tone: "violet",
  },
  {
    id: "historical-sales",
    icon: "PA",
    title: "Fuentes e histórico",
    description: "Importaciones y reglas del histórico comercial.",
    tone: "violet",
  },
  {
    id: "tracking-layout",
    icon: "PA",
    title: "Diseño del seguimiento",
    description: "Visibilidad y orden del seguimiento mensual.",
    tone: "violet",
  },
  {
    id: "portfolio",
    icon: "PA",
    title: "Distribución de clientes",
    description: "Asigna o transfiere clientes entre vendedores.",
    tone: "violet",
  },
  {
    id: "maintenance",
    icon: "MA",
    title: "Respaldos y mantenimiento",
    description: "Consulta el alcance del mantenimiento del sistema.",
    tone: "cyan",
  },
  {
    id: "about",
    icon: "AB",
    title: "Acerca de",
    description: "Información de esta versión y su plataforma.",
    tone: "blue",
  },
];
const labels: Record<string, string> = {
  order: "Pedidos",
  approval: "Aprobaciones",
  rejection: "Rechazos",
  credit: "Créditos",
  billing: "Facturación",
  stock: "Stock",
  system: "Sistema",
};
const api = async (path: string, init?: RequestInit) => {
  const response = await fetch("/api" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok)
    throw Error(
      (await response.json().catch(() => ({}))).message ||
        "No se pudo completar la acción.",
    );
  return response.status === 204 ? null : response.json();
};
const decodeKey = (value: string) => {
  const padding = "=".repeat((4 - (value.length % 4)) % 4),
    raw = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((x) => x.charCodeAt(0)));
};
export function SettingsModule({
  user,
  onLogout,
  navigate,
  initialSection,
  mode = "account",
  onBack,
}: {
  user: any;
  onLogout: () => void;
  navigate: (view: string) => void;
  initialSection?: SettingsSection;
  mode?: "account" | "admin";
  onBack?: () => void;
}) {
  const [prefs, setPrefs] = useState<Preference[]>([]),
    [devices, setDevices] = useState<Device[]>([]),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [theme, setTheme] = useState<ThemePreference>(getThemePreference()),
    [density, setDensity] = useState(
      () => localStorage.getItem("demo.density") || "comfortable",
    ),
    [confirmActions, setConfirmActions] = useState(
      () => localStorage.getItem("lc.confirmActions") !== "false",
    ),
    [portfolioSeller] = useState(()=>Number(sessionStorage.getItem("airy.portfolio.seller"))||undefined),
    [portfolioAccess, setPortfolioAccess] = useState(user.role==="Admin"),
    [section, setSection] = useState<SettingsSection | null>(()=>sessionStorage.getItem("airy.portfolio.seller")?"portfolio":initialSection??null),
    [settingsQuery, setSettingsQuery] = useState("");
  const accountSections:SettingsSection[]=["account","notifications","devices","appearance","privacy","security","about"];
  const adminSections:SettingsSection[]=["integrations","parameters","historical-sales","tracking-layout","maintenance"];
  const visibleSectionIds=mode==="account"?accountSections:adminSections;
  useEffect(()=>{
    sessionStorage.removeItem("airy.portfolio.seller");
    fetch("/api/commercial-portfolio/access").then(response=>response.ok?response.json():null)
      .then(result=>{if(result)setPortfolioAccess(result.read)}).catch(()=>{});
  },[user.role]);
  const load = async () => {
    try {
      const [p, d] = await Promise.all([
        api("/notifications/preferences"),
        api("/notifications/devices"),
      ]);
      setPrefs(p);
      setDevices(d);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 4200);
    return () => window.clearTimeout(timer);
  }, [message]);
  const savePreferences = async () => {
    setBusy(true);
    try {
      await api("/notifications/preferences", {
        method: "PUT",
        body: JSON.stringify(prefs),
      });
      setMessage("Preferencias guardadas.");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const register = async () => {
    setBusy(true);
    setMessage("");
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window))
        throw Error("Este navegador no admite Web Push.");
      if (Notification.permission === "denied")
        throw Error(
          "El permiso está bloqueado. Habilítalo desde la configuración del navegador.",
        );
      const config = await api("/notifications/config");
      if (!config.pushAvailable)
        throw Error("Web Push todavía no está configurado en el servidor.");
      const worker = await navigator.serviceWorker.register("/sw.js"),
        permission = await Notification.requestPermission();
      if (permission !== "granted")
        throw Error("No se concedió permiso para notificaciones.");
      let subscription = await worker.pushManager.getSubscription();
      subscription ??= await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeKey(config.vapidPublicKey) as BufferSource,
      });
      const data = subscription.toJSON();
      const savedDevice = await api("/notifications/devices", {
        method: "POST",
        body: JSON.stringify({
          name: deviceName(),
          platform: platformName(),
          endpoint: data.endpoint,
          p256dh: data.keys?.p256dh,
          auth: data.keys?.auth,
          continueAfterLogout: true,
          showDetailsOnLock: false,
        }),
      });
      if (savedDevice?.id)
        localStorage.setItem("lc.currentPushDeviceId", String(savedDevice.id));
      await load();
      setMessage("Este dispositivo quedó registrado correctamente.");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const updateDevice = async (device: Device, changes: Partial<Device>) => {
    const next = { ...device, ...changes };
    setDevices((v) => v.map((x) => (x.id === device.id ? next : x)));
    try {
      if ("active" in changes)
        await api(`/notifications/devices/${device.id}/active`, {
          method: "PUT",
          body: JSON.stringify({ active: next.active }),
        });
      else
        await api(`/notifications/devices/${device.id}`, {
          method: "PUT",
          body: JSON.stringify({
            name: next.name,
            continueAfterLogout: next.continueAfterLogout,
            showDetailsOnLock: next.showDetailsOnLock,
          }),
        });
      return true;
    } catch (e) {
      setDevices((v) => v.map((x) => (x.id === device.id ? device : x)));
      setMessage((e as Error).message);
      return false;
    }
  };
  const remove = async (device: Device) => {
    if (
      confirmActions &&
      !confirm(`¿Eliminar “${device.name}”? Dejará de recibir notificaciones.`)
    )
      return;
    await api(`/notifications/devices/${device.id}`, { method: "DELETE" });
    setDevices((v) => v.filter((x) => x.id !== device.id));
    setMessage("Dispositivo eliminado.");
  };
  const changeTheme = (value: ThemePreference) => {
    setTheme(value);
    setThemePreference(value);
  };
  const changeDensity = (value: string) => {
    setDensity(value);
    localStorage.setItem("demo.density", value);
    document.body.classList.toggle("compact-ui", value === "compact");
  };
  const changeConfirmations = (value: boolean) => {
    setConfirmActions(value);
    localStorage.setItem("lc.confirmActions", String(value));
  };
  return (
    <section className="settings-page">
      {section === null ? (
        <SettingsHome
          query={settingsQuery}
          setQuery={setSettingsQuery}
          open={setSection}
          user={user}
          portfolioAccess={portfolioAccess}
          navigate={navigate}
        />
      ) : (
        <>
          <div className="settings-layout settings-detail-layout">
            <nav
              className="settings-nav"
              aria-label="Categorías de configuración"
            >
              <div className="settings-side-title">
                <SettingsIcon name="CF" />
                <b>Configuración</b>
              </div>
              {settingsSections.filter((item) => visibleSectionIds.includes(item.id) && (item.id==="portfolio"?portfolioAccess:(!["maintenance","historical-sales","tracking-layout"].includes(item.id) || user.role === "Admin"))).map((item) => (
                <button
                  key={item.id}
                  className={section === item.id ? "active" : ""}
                  onClick={() => setSection(item.id)}
                  aria-current={section === item.id ? "page" : undefined}
                >
                  <span className={`settings-mini-icon ${item.tone}`}>
                    <SettingsIcon name={item.icon} />
                  </span>
                  <span>{item.title}</span>
                  <b>›</b>
                </button>
              ))}
            </nav>
            <div className="settings-detail-main">
              <nav className="settings-breadcrumb" aria-label="Ruta de navegación">
                <button onClick={() => onBack?onBack():setSection(null)}>{mode==="account"?"Mi cuenta":"Administración"}</button>
                <span>/</span>
                <b>{settingsSections.find((x) => x.id === section)?.title}</b>
                {section === "parameters" && <><span aria-hidden="true">›</span><span aria-current="page">Configuración Retail</span></>}
              </nav>
              {section !== "parameters" && <header className="settings-title settings-detail-hero">
                <div>
                  <span className="settings-kicker">{mode==="account"?"MI CUENTA":"ADMINISTRACIÓN"}</span>
                  <span className={`settings-card-icon ${settingsSections.find((x) => x.id === section)?.tone}`}>
                    <SettingsIcon name={settingsSections.find((x) => x.id === section)?.icon || "CU"} />
                  </span>
                  <h1>{settingsSections.find((x) => x.id === section)?.title}</h1>
                  <small className="settings-detail-description">{settingsSections.find((x) => x.id === section)?.description}</small>
                </div>
                {message && <div className="settings-message" role="status">{message}<button onClick={() => setMessage("")} aria-label="Cerrar mensaje">×</button></div>}
              </header>}
            <div className="settings-content">
              {section === "account" && (
                <AccountProfile fallbackUser={user} notify={setMessage} />
              )}
              {false && section === "appearance" && (
                <SettingsCard
                  className="settings-appearance"
                  icon="AP"
                  title="Apariencia"
                  description="Tema y densidad de la interfaz."
                >
                  <div className="appearance-options">
                    {(
                      [
                        ["light", "Claro", "Interfaz luminosa"],
                        ["dark", "Oscuro", "Menor brillo"],
                        ["system", "Sistema", "Sigue tu dispositivo"],
                      ] as const
                    ).map(([value, title, help]) => (
                      <label
                        key={value}
                        className={theme === value ? "selected" : ""}
                      >
                        <input
                          type="radio"
                          name="theme"
                          checked={theme === value}
                          onChange={() => changeTheme(value)}
                        />
                        <i
                          className={`theme-preview ${value}`}
                          aria-hidden="true"
                        />
                        <span>
                          <b>{title}</b>
                          <small>{help}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="settings-control-row">
                    <span>
                      <b>Densidad de interfaz</b>
                      <small>Ajusta el espacio entre filas y controles.</small>
                    </span>
                    <div className="segmented-control">
                      <button
                        className={density === "comfortable" ? "active" : ""}
                        onClick={() => changeDensity("comfortable")}
                      >
                        Cómoda
                      </button>
                      <button
                        className={density === "compact" ? "active" : ""}
                        onClick={() => changeDensity("compact")}
                      >
                        Compacta
                      </button>
                    </div>
                  </div>
                </SettingsCard>
              )}
              {section === "appearance" && (
                <AppearanceSettingsPanel
                  theme={theme}
                  saveTheme={changeTheme}
                  notify={setMessage}
                />
              )}
              {section === "preferences" && (
                <SettingsCard
                  className="settings-full"
                  icon="PF"
                  title="Preferencias de la aplicación"
                  description="Comportamiento general de la interfaz."
                >
                  <div className="settings-control-row">
                    <span>
                      <b>Densidad de interfaz</b>
                      <small>Ajusta el espacio entre filas y controles.</small>
                    </span>
                    <div className="segmented-control">
                      <button
                        className={density === "comfortable" ? "active" : ""}
                        onClick={() => changeDensity("comfortable")}
                      >
                        Cómoda
                      </button>
                      <button
                        className={density === "compact" ? "active" : ""}
                        onClick={() => changeDensity("compact")}
                      >
                        Compacta
                      </button>
                    </div>
                  </div>
                  <label className="settings-control-row">
                    <span>
                      <b>Confirmar acciones sensibles</b>
                      <small>
                        Solicita confirmación antes de eliminar dispositivos.
                      </small>
                    </span>
                    <input
                      type="checkbox"
                      checked={confirmActions}
                      onChange={(e) => changeConfirmations(e.target.checked)}
                    />
                  </label>
                </SettingsCard>
              )}
              {section === "notifications" && (
                <NotificationSettingsPanel
                  prefs={prefs} setPrefs={setPrefs} devices={devices}
                  busy={busy} setBusy={setBusy} notify={setMessage}
                  register={register} openDevices={() => setSection("devices")}
                  openAccount={() => setSection("account")}
                />
              )}
              {false && section === "devices" && (
                <SettingsCard
                  className="settings-devices-card settings-full"
                  icon="DI"
                  title="Dispositivos"
                  description="Equipos autorizados para recibir notificaciones Push."
                >
                  <div className="device-explainer">
                    Estos dispositivos no representan sesiones abiertas.
                  </div>
                  {devices.length ? (
                    <div className="settings-devices">
                      {devices.map((device) => (
                        <article
                          className={`settings-device ${device.active ? "" : "paused"}`}
                          key={device.id}
                        >
                          <div className="device-symbol" aria-hidden="true">
                            {device.platform
                              .toLowerCase()
                              .match(/android|iphone|ipad|mobile/)
                              ? "▯"
                              : "▱"}
                          </div>
                          <div className="device-main">
                            <input
                              value={device.name}
                              aria-label="Nombre del dispositivo"
                              onChange={(e) =>
                                setDevices((v) =>
                                  v.map((x) =>
                                    x.id === device.id
                                      ? { ...x, name: e.target.value }
                                      : x,
                                  ),
                                )
                              }
                              onBlur={() =>
                                void updateDevice(device, {
                                  name:
                                    device.name.trim() || "Este dispositivo",
                                })
                              }
                            />
                            <small>
                              {device.platform} ·{" "}
                              {device.active ? "Activo" : "Pausado"} · última
                              conexión {formatDate(device.lastSeenAt)}
                            </small>
                          </div>
                          <div className="device-buttons">
                            <button
                              onClick={() =>
                                void updateDevice(device, {
                                  active: !device.active,
                                })
                              }
                            >
                              {device.active ? "Pausar" : "Activar"}
                            </button>
                            <button
                              className="danger"
                              onClick={() => void remove(device)}
                            >
                              Eliminar
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="settings-empty">
                      <b>No hay dispositivos registrados</b>
                      <small>
                        Activa Web Push para recibir alertas con la aplicación
                        cerrada.
                      </small>
                      <button onClick={register} disabled={busy}>
                        Registrar este dispositivo
                      </button>
                    </div>
                  )}
                </SettingsCard>
              )}
              {section === "devices" && (
                <DevicesSettingsPanel
                  devices={devices}
                  busy={busy}
                  register={register}
                  updateDevice={updateDevice}
                  remove={remove}
                  notify={setMessage}
                  openNotifications={() => setSection("notifications")}
                />
              )}
              {section === "privacy" && (
                <PrivacySettingsPanel
                  userKey={String(user.id ?? user.userName ?? "current")}
                  busy={busy}
                  setBusy={setBusy}
                  notify={setMessage}
                />
              )}
              {section === "security" && (
                <SettingsCard
                  className="settings-security settings-security-session settings-full"
                  icon="DI"
                  title="Sesión"
                  description="Finaliza tu sesión actual en el sistema."
                >
                  <button className="security-logout-button" onClick={onLogout}>
                    <LogOut aria-hidden="true" />
                    Cerrar sesión
                  </button>
                </SettingsCard>
              )}
              {section === "integrations" && (
                <SystemInfoCard
                  icon="IN"
                  title="Integraciones"
                  description="Conexiones disponibles actualmente."
                >
                  <InfoRow
                    title="Web Push"
                    text="Integración activa mediante Service Worker y claves VAPID configuradas en el servidor."
                  />
                  <InfoRow
                    title="Tiempo real"
                    text="Actualización de pedidos y alertas mediante el canal SSE existente."
                  />
                </SystemInfoCard>
              )}
              {section === "parameters" && (
                <RetailSettingsPanel isAdmin={user.role === "Admin"} />
              )}
              {section === "historical-sales" && user.role === "Admin" && <CommercialHistoricalSettings />}
              {section === "tracking-layout" && user.role === "Admin" && <CommercialTrackingLayout />}
              {section === "portfolio" && portfolioAccess && <CommercialPortfolio initialSeller={portfolioSeller}/>}
              {section === "maintenance" && (
                <BackupMaintenance />
              )}
              {section === "about" && (
                <SystemInfoCard
                  icon="AB"
                  title="Acerca de"
                  description="Información de la plataforma."
                >
                  <InfoRow
                    title="LC Group · Gestión de pedidos"
                    text="Aplicación React con backend ASP.NET Core y SQL Server."
                  />
                  <InfoRow
                    title="Compatibilidad"
                    text="Preparada para entornos locales, Vercel, MonsterASP.NET e IIS."
                  />
                </SystemInfoCard>
              )}
            </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
type AccountProfileData={id:number;userName:string;role:string;firstName:string;lastName:string;email:string;phone:string;area:string;createdAt:string};
function AccountProfile({fallbackUser,notify}:{fallbackUser:any;notify:(value:string)=>void}){
  const [profile,setProfile]=useState<AccountProfileData|null>(null);
  const [form,setForm]=useState({firstName:"",lastName:"",userName:fallbackUser.user||"",email:"",phone:""});
  const [initial,setInitial]=useState("");
  const [availability,setAvailability]=useState<"idle"|"checking"|"available"|"taken">("idle");
  const [saving,setSaving]=useState(false);
  useEffect(()=>{void api("/account/profile").then((data:AccountProfileData)=>{setProfile(data);const next={firstName:data.firstName,lastName:data.lastName,userName:data.userName,email:data.email,phone:data.phone};setForm(next);setInitial(JSON.stringify(next));}).catch((e)=>notify(e.message));},[]);
  useEffect(()=>{const value=form.userName.trim();if(!profile||!value){setAvailability("idle");return;}if(value.toLocaleLowerCase()===profile.userName.trim().toLocaleLowerCase()){setAvailability("available");return;}setAvailability("checking");const timer=window.setTimeout(()=>{void api(`/users/username-availability?username=${encodeURIComponent(value)}&excludeId=${profile.id}`).then((x)=>setAvailability(x.available?"available":"taken")).catch(()=>setAvailability("idle"));},400);return()=>window.clearTimeout(timer);},[form.userName,profile]);
  if(!profile)return <div className="account-loading">Cargando información de la cuenta…</div>;
  const fullName=`${form.firstName} ${form.lastName}`.trim()||profile.userName;
  const initials=(form.firstName+" "+form.lastName).trim().split(/\s+/).slice(0,2).map(x=>x[0]?.toUpperCase()).join("")||profile.userName.slice(0,2).toUpperCase();
  const changed=JSON.stringify(form)!==initial;
  const set=(key:keyof typeof form,value:string)=>setForm(current=>({...current,[key]:value}));
  const cancel=()=>setForm(JSON.parse(initial));
  return <div className="account-workspace">
    <aside className="account-profile-card">
      <div className="account-avatar" aria-hidden="true">{initials}</div>
      <h2>{fullName}</h2><span className="account-username">{form.userName}</span>
      <span className="account-role">{roleName(profile.role)}</span>
      <div className="account-meta">
        {form.email&&<span><b>Correo</b>{form.email}</span>}
        {profile.area&&<span><b>Área</b>{profile.area}</span>}
        {profile.createdAt&&<span><b>Miembro desde</b>{new Intl.DateTimeFormat("es-PE",{month:"short",year:"numeric"}).format(new Date(profile.createdAt))}</span>}
      </div>
    </aside>
    <form className="account-form-card" onSubmit={async e=>{e.preventDefault();setSaving(true);try{const clean={...form,userName:form.userName.trim()};await api("/account/profile",{method:"PUT",body:JSON.stringify(clean)});setForm(clean);setInitial(JSON.stringify(clean));setProfile({...profile,...clean});notify("Los cambios de tu cuenta se guardaron correctamente.");}catch(e){notify((e as Error).message);}finally{setSaving(false);}}}>
      <header><span className="settings-mini-icon blue"><SettingsIcon name="MA"/></span><div><h2>Información personal</h2></div></header>
      <div className="account-form-grid">
        <label><span>Nombres <em>*</em></span><input required maxLength={100} value={form.firstName} onChange={e=>set("firstName",e.target.value)}/></label>
        <label><span>Apellidos <em>*</em></span><input required maxLength={100} value={form.lastName} onChange={e=>set("lastName",e.target.value)}/></label>
        <label><span>Correo electrónico <i>(opcional)</i></span><input type="email" maxLength={180} value={form.email} onChange={e=>set("email",e.target.value)}/></label>
        <label><span>Teléfono <i>(opcional)</i></span><input type="tel" maxLength={40} value={form.phone} onChange={e=>set("phone",e.target.value)}/></label>
        <label className="account-role-field"><span>Rol <em>*</em></span><input value={roleName(profile.role)} readOnly aria-readonly="true"/></label>
      </div>
      <footer><button type="button" className="account-cancel" onClick={cancel} disabled={!changed||saving}>Cancelar</button><button type="submit" className="account-save" disabled={!changed||saving||!form.firstName.trim()||!form.lastName.trim()}>{saving?"Guardando…":"Guardar cambios"}</button></footer>
    </form>
  </div>;
}
function AppearanceSettingsPanel({theme,saveTheme,notify}:{theme:ThemePreference;saveTheme:(value:ThemePreference)=>void;notify:(value:string)=>void}) {
  const [draft,setDraft]=useState<ThemePreference>(theme);
  useEffect(()=>setDraft(theme),[theme]);
  const options:[ThemePreference,string,string,LucideIcon][]=[
    ["light","Claro","Interfaz clara y luminosa.",Sun],
    ["dark","Oscuro","Reduce el brillo de la pantalla.",Moon],
    ["system","Sistema","Sigue el tema de tu dispositivo.",Monitor],
  ];
  const dirty=draft!==theme;
  const save=()=>{saveTheme(draft);notify("La apariencia se guardó correctamente.")};
  const reset=()=>setDraft("system");
  return <div className="appearance-settings-view">
    <section className="appearance-theme-card">
      <header><span className="appearance-section-icon"><Monitor/></span><div><h2>Tema de la aplicación</h2><p>Selecciona una opción de visualización.</p></div></header>
      <div className="theme-choice-grid">
        {options.map(([value,title,help,Icon])=><button type="button" key={value} className={`theme-choice ${value}${draft===value?" selected":""}`} onClick={()=>setDraft(value)} aria-pressed={draft===value}>
          {draft===value&&<span className="theme-choice-check"><Check/></span>}<Icon/><b>{title}</b><small>{help}</small>
        </button>)}
      </div>
      <div className="appearance-theme-note"><Info/><span><b>{draft==="system"?"Sistema:":draft==="dark"?"Oscuro:":"Claro:"}</b> {draft==="system"?"se ajusta automáticamente al tema de tu dispositivo.":draft==="dark"?"usa una interfaz oscura de alto contraste.":"usa una interfaz clara y luminosa."}</span></div>
    </section>
    <footer className="appearance-actions"><button type="button" className="appearance-reset" onClick={reset} disabled={draft==="system"}><RotateCcw/>Restablecer</button><button type="button" className="appearance-save" onClick={save} disabled={!dirty}><Check/>Guardar cambios</button></footer>
  </div>;
}

function DevicesSettingsPanel({devices,busy,register,updateDevice,remove,notify,openNotifications}:{devices:Device[];busy:boolean;register:()=>Promise<void>;updateDevice:(device:Device,changes:Partial<Device>)=>Promise<boolean>;remove:(device:Device)=>Promise<void>;notify:(value:string)=>void;openNotifications:()=>void}) {
  const [query,setQuery]=useState("");
  const [selectedId,setSelectedId]=useState<number|null>(devices[0]?.id??null);
  const [menuId,setMenuId]=useState<number|null>(null);
  const [channelEnabled,setChannelEnabled]=useState(true);
  const [currentRegistered,setCurrentRegistered]=useState(false);
  const storedCurrentId=Number(localStorage.getItem("lc.currentPushDeviceId")||0);
  const currentDeviceId=storedCurrentId||(currentRegistered?(devices.find(x=>x.platform===platformName()||x.name===deviceName())?.id??0):0);
  const currentLinked=currentRegistered&&currentDeviceId>0&&devices.some(x=>x.id===currentDeviceId);
  useEffect(()=>{void api("/notifications/settings").then(v=>setChannelEnabled(v.deviceChannelEnabled!==false)).catch(()=>{});},[]);
  useEffect(()=>{if(!devices.some(x=>x.id===selectedId))setSelectedId(devices[0]?.id??null);},[devices,selectedId]);
  useEffect(()=>{void (async()=>{try{if(!("serviceWorker" in navigator))return;const registration=await navigator.serviceWorker.getRegistration();const subscription=await registration?.pushManager.getSubscription();setCurrentRegistered(Boolean(subscription));}catch{setCurrentRegistered(false)}})();},[devices]);
  const selected=devices.find(x=>x.id===selectedId)||null;
  const filtered=devices.filter(x=>`${x.name} ${x.platform}`.toLocaleLowerCase("es").includes(query.trim().toLocaleLowerCase("es")));
  const active=devices.filter(x=>x.active).length;
  const save=async(device:Device,changes:Partial<Device>)=>{const ok=await updateDevice(device,changes);if(ok)notify("Cambios del dispositivo guardados.");};
  const rename=async(device:Device)=>{const value=prompt("Nuevo nombre del dispositivo",device.name)?.trim();setMenuId(null);if(value&&value!==device.name)await save(device,{name:value});};
  const test=async(device:Device)=>{setMenuId(null);try{if(Notification.permission!=="granted")throw Error("Primero permite las notificaciones en este navegador.");const registration=await navigator.serviceWorker.getRegistration();if(!registration)throw Error("Este dispositivo todavía no está preparado para recibir avisos.");await registration.showNotification("Notificación de prueba",{body:`${device.name} está listo para recibir avisos.`,icon:"/app-icon.svg",tag:"lc-device-test"});notify("Notificación de prueba enviada.");}catch(e){notify((e as Error).message)}};
  const removeOne=async(device:Device)=>{setMenuId(null);try{await remove(device);if(device.id===storedCurrentId)localStorage.removeItem("lc.currentPushDeviceId");}catch(e){notify((e as Error).message)}};
  const DeviceIcon=({platform}:{platform:string})=>platform.toLowerCase().match(/android|iphone|ipad|mobile|ios/)?<TabletSmartphone/>:<Laptop/>;
  return <div className="devices-settings-view">
    <div className="device-stats">
      <article><span className="device-stat-icon blue"><TabletSmartphone/></span><div><b>{devices.length}</b><small>Dispositivos registrados</small></div></article>
      <article><span className="device-stat-icon green"><CheckCircle2/></span><div><b>{active}</b><small>Activos</small></div></article>
      <article><span className="device-stat-icon slate"><PauseCircle/></span><div><b>{devices.length-active}</b><small>En pausa</small></div></article>
      <article className="device-register-stat">{currentLinked?<span className="current-device-ready"><CheckCircle2/><b>Este dispositivo está registrado</b></span>:<button onClick={register} disabled={busy}><TabletSmartphone/>Registrar este dispositivo</button>}</article>
    </div>
    <div className="devices-workspace">
      <section className="devices-list-card">
        <header><div className="device-card-title"><span className="device-stat-icon blue"><MonitorSmartphone/></span><div><h2>Mis dispositivos</h2><p>Lista de dispositivos vinculados a tu cuenta.</p></div></div><label className="device-search"><Search/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar dispositivo…"/></label></header>
        <div className="devices-table" role="table" aria-label="Mis dispositivos">
          <div className="devices-table-head" role="row"><span>Dispositivo</span><span>Último uso</span><span>Estado</span><span>Notificaciones</span><span>Acciones</span></div>
          {filtered.map(device=><div className={`device-table-row${selectedId===device.id?" selected":""}`} role="row" key={device.id} onClick={()=>setSelectedId(device.id)}>
            <div className="device-ident"><span className="device-type-icon"><DeviceIcon platform={device.platform}/></span><span><b>{device.name}</b><small>{device.platform}{device.id===currentDeviceId&&<em>Este dispositivo</em>}</small></span></div>
            <span className="device-last-use">{formatDate(device.lastSeenAt)}</span>
            <span><i className={`device-status ${device.active?"active":"paused"}`}>{device.active?"Activo":"En pausa"}</i></span>
            <span><Toggle checked={device.active} disabled={!channelEnabled} label={`Notificaciones de ${device.name}`} onChange={value=>void save(device,{active:value})}/></span>
            <span className="device-menu-wrap"><button className="device-menu-button" aria-label={`Acciones de ${device.name}`} onClick={e=>{e.stopPropagation();setMenuId(menuId===device.id?null:device.id)}}><MoreVertical/></button>{menuId===device.id&&<div className="device-menu" onClick={e=>e.stopPropagation()}><button onClick={()=>void rename(device)}><Pencil/>Cambiar nombre</button>{device.id===currentDeviceId&&<button onClick={()=>void test(device)}><BellRing/>Enviar notificación de prueba</button>}<button onClick={()=>{setMenuId(null);void save(device,{active:!device.active})}}><PauseCircle/>{device.active?"Pausar notificaciones":"Activar notificaciones"}</button><button className="danger" onClick={()=>void removeOne(device)}><Trash2/>Eliminar dispositivo</button></div>}</span>
          </div>)}
          {!filtered.length&&<div className="device-table-empty"><MonitorSmartphone/><b>{devices.length?"No se encontraron dispositivos":"No hay dispositivos registrados"}</b><small>{devices.length?"Prueba con otro término de búsqueda.":"Registra este dispositivo para comenzar."}</small></div>}
        </div>
      </section>
      <div className="device-options-card" role="complementary" aria-label="Opciones del dispositivo">
        <header><span className="device-stat-icon blue"><Settings/></span><div><h2>Opciones del dispositivo</h2><p>Aplica ajustes al dispositivo seleccionado.</p></div></header>
        {!channelEnabled&&<div className="device-channel-warning"><Bell/><span><b>Canal de dispositivo desactivado</b><small>Actívalo en Notificaciones para recibir avisos.</small></span><button onClick={openNotifications}>Ir a Notificaciones</button></div>}
        {selected?<><div className="selected-device-name"><DeviceIcon platform={selected.platform}/><span><b>{selected.name}</b><small>{selected.platform}</small></span></div>
          <OptionRow icon={BellRing} title="Recibir notificaciones" help="Permitir avisos en este dispositivo."><Toggle checked={selected.active} disabled={!channelEnabled} label="Recibir notificaciones" onChange={value=>void save(selected,{active:value})}/></OptionRow>
          <div className={!selected.active||!channelEnabled?"device-dependent disabled":"device-dependent"}><OptionRow icon={Eye} title="Mostrar detalles" help="Ver el contenido en la pantalla bloqueada."><Toggle checked={selected.showDetailsOnLock} disabled={!selected.active||!channelEnabled} label="Mostrar detalles" onChange={value=>void save(selected,{showDetailsOnLock:value})}/></OptionRow>
          <OptionRow icon={LogOut} title="Seguir recibiendo avisos sin sesión" help="Mantener los avisos aunque cierres sesión."><Toggle checked={selected.continueAfterLogout} disabled={!selected.active||!channelEnabled} label="Avisos sin sesión" onChange={value=>void save(selected,{continueAfterLogout:value})}/></OptionRow></div>
        </>:<div className="device-options-empty"><MonitorSmartphone/><b>Selecciona un dispositivo</b><small>Sus opciones aparecerán aquí.</small></div>}
      </div>
    </div>
  </div>;
}

type NotificationSettings = {
  appChannelEnabled:boolean; deviceChannelEnabled:boolean; soundEnabled:boolean;
  doNotDisturb:boolean; quietFrom:string; quietUntil:string; quietDays:string[];
  showDetailsOnLock:boolean; continueAfterLogout:boolean; timeZoneId:string;
  userHasEmail:boolean; emailAvailable:boolean; activeDeviceCount:number;
};
const notificationDefaults:NotificationSettings={appChannelEnabled:true,deviceChannelEnabled:true,soundEnabled:true,doNotDisturb:false,quietFrom:"22:00",quietUntil:"07:00",quietDays:["1","2","3","4","5","6","7"],showDetailsOnLock:false,continueAfterLogout:true,timeZoneId:"America/Lima",userHasEmail:false,emailAvailable:false,activeDeviceCount:0};
const eventMeta:Record<string,{title:string;help:string;icon:LucideIcon;tone:string}>={
  order:{title:"Nueva orden",help:"Cuando se registra un pedido.",icon:ShoppingCart,tone:"blue"},
  approval:{title:"Pedido aprobado",help:"Cuando un pedido avanza.",icon:BadgeCheck,tone:"green"},
  rejection:{title:"Pedido rechazado",help:"Cuando un pedido no continúa.",icon:CircleX,tone:"rose"},
  credit:{title:"Crédito pendiente",help:"Cuando requiere revisión de crédito.",icon:Coins,tone:"amber"},
  system:{title:"Aprobación registrada",help:"Cuando se registra una aprobación.",icon:ClipboardCheck,tone:"violet"},
  billing:{title:"Listo para facturación",help:"Cuando un pedido está preparado.",icon:PackageCheck,tone:"cyan"},
  stock:{title:"Stock actualizado",help:"Cuando cambian las existencias.",icon:Boxes,tone:"violet"},
};
function Toggle({checked,disabled=false,small=false,label,onChange}:{checked:boolean;disabled?:boolean;small?:boolean;label:string;onChange:(value:boolean)=>void}){
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={`notification-switch${checked?" on":""}${small?" small":""}`} onClick={()=>onChange(!checked)}><span/></button>;
}
function PrivacySettingsPanel({userKey,busy,setBusy,notify}:{userKey:string;busy:boolean;setBusy:(value:boolean)=>void;notify:(value:string)=>void}){
  const storageKey=`lc.activityRegistration.${userKey}`;
  const [settings,setSettings]=useState<NotificationSettings>(notificationDefaults);
  const [activityEnabled,setActivityEnabled]=useState(()=>localStorage.getItem(storageKey)!=="false");
  const [saved,setSaved]=useState("");
  useEffect(()=>{void api("/notifications/settings").then(value=>{const next={...notificationDefaults,...value,quietDays:(value.quietDays||[]).map(String)};setSettings(next);setSaved(JSON.stringify({details:next.showDetailsOnLock,activity:localStorage.getItem(storageKey)!=="false"}))}).catch((error)=>notify((error as Error).message));},[storageKey]);
  const current=JSON.stringify({details:settings.showDetailsOnLock,activity:activityEnabled});
  const dirty=Boolean(saved)&&saved!==current;
  const reset=()=>{setSettings(value=>({...value,showDetailsOnLock:true}));setActivityEnabled(true)};
  const save=async()=>{setBusy(true);try{await api("/notifications/settings",{method:"PUT",body:JSON.stringify({...settings,quietDays:settings.quietDays.map(Number)})});localStorage.setItem(storageKey,String(activityEnabled));setSaved(current);notify("La privacidad se guardó correctamente.")}catch(error){notify((error as Error).message)}finally{setBusy(false)}};
  return <div className="privacy-settings-view settings-full">
    <section className="privacy-setting-row">
      <span className="privacy-setting-icon blue"><Eye/></span>
      <div><h2>Información en notificaciones</h2><p>Define cuánto detalle mostrar en tus avisos (órdenes, estados, etc.).</p></div>
      <Toggle checked={settings.showDetailsOnLock} label="Información en notificaciones" onChange={value=>setSettings(currentSettings=>({...currentSettings,showDetailsOnLock:value}))}/>
    </section>
    <section className="privacy-setting-row">
      <span className="privacy-setting-icon green"><Clock3/></span>
      <div><h2>Actividad y registro</h2><p>Permite registrar tu actividad en el sistema para mejorar la seguridad y la trazabilidad.</p></div>
      <Toggle checked={activityEnabled} label="Actividad y registro" onChange={setActivityEnabled}/>
    </section>
    <div className="privacy-actions">
      <button type="button" className="privacy-reset" onClick={reset} disabled={busy}><RotateCcw/>Restablecer</button>
      <button type="button" className="privacy-save" onClick={save} disabled={!dirty||busy}><Check/>Guardar cambios</button>
    </div>
  </div>;
}
function NotificationSettingsPanel({prefs,setPrefs,devices,busy,setBusy,notify,register,openDevices,openAccount}:{prefs:Preference[];setPrefs:React.Dispatch<React.SetStateAction<Preference[]>>;devices:Device[];busy:boolean;setBusy:(v:boolean)=>void;notify:(v:string)=>void;register:()=>Promise<void>;openDevices:()=>void;openAccount:()=>void}){
  const [settings,setSettings]=useState<NotificationSettings>(notificationDefaults);
  const [saved,setSaved]=useState("");
  const [ready,setReady]=useState(false);
  useEffect(()=>{void api("/notifications/settings").then((value)=>{const next={...notificationDefaults,...value,quietDays:(value.quietDays||[]).map(String)};setSettings(next);setReady(true)}).catch((e)=>notify((e as Error).message));},[]);
  useEffect(()=>{if(ready&&!saved)setSaved(JSON.stringify({settings,prefs}));},[ready,prefs]);
  const current=JSON.stringify({settings,prefs}),dirty=ready&&saved!==current;
  const activeDevices=devices.filter(x=>x.active).length;
  const changePref=(category:string,key:"appEnabled"|"deviceEnabled",value:boolean)=>setPrefs(v=>v.map(x=>x.category===category?{...x,[key]:value}:x));
  const save=async()=>{setBusy(true);notify("");try{await Promise.all([api("/notifications/preferences",{method:"PUT",body:JSON.stringify(prefs)}),api("/notifications/settings",{method:"PUT",body:JSON.stringify({...settings,quietDays:settings.quietDays.map(Number)})})]);setSaved(current);notify("Preferencias guardadas correctamente.");}catch(e){notify((e as Error).message)}finally{setBusy(false)}};
  const cancel=()=>{if(!saved)return;const old=JSON.parse(saved);setSettings(old.settings);setPrefs(old.prefs);notify("Se restauró la última configuración guardada.")};
  const toggleDay=(day:string)=>setSettings(v=>({...v,quietDays:v.quietDays.includes(day)?v.quietDays.filter(x=>x!==day):[...v.quietDays,day]}));
  const valid=!settings.doNotDisturb||settings.quietDays.length>0;
  const testSound=()=>{try{const AudioContextClass=window.AudioContext||(window as any).webkitAudioContext;const ctx=new AudioContextClass(),osc=ctx.createOscillator(),gain=ctx.createGain();osc.frequency.value=720;gain.gain.setValueAtTime(.08,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.18);osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.18)}catch{notify("El navegador bloqueó la reproducción del sonido.")}};
  return <div className="notification-settings">
    <section className="notification-card notification-channels">
      <div className="notification-section-heading"><span className="notification-icon blue"><Layers3/></span><div><h2>Recibir notificaciones por</h2><p>Elige dónde deseas recibir tus avisos.</p></div></div>
      <div className="channel-grid">
        <article><span className="notification-icon blue"><AppWindow/></span><div><b>En la aplicación</b><small>Avisos dentro del sistema.</small></div><Toggle checked={settings.appChannelEnabled} label="En la aplicación" onChange={v=>setSettings(s=>({...s,appChannelEnabled:v}))}/></article>
        <article><span className="notification-icon cyan"><Smartphone/></span><div><b>En mi dispositivo</b><small>Avisos en celular o computadora.</small></div><Toggle checked={settings.deviceChannelEnabled} label="En mi dispositivo" onChange={v=>setSettings(s=>({...s,deviceChannelEnabled:v}))}/></article>
        <article className="channel-unavailable"><span className="notification-icon"><Mail/></span><div><b>Por correo <em>No disponible</em></b><small>{settings.userHasEmail?"Este canal aún no está habilitado.":<>Agrega un correo en <button onClick={openAccount}>Mi cuenta</button>.</>}</small></div><Toggle checked={false} disabled label="Por correo" onChange={()=>{}}/></article>
      </div>
    </section>
    <div className="notification-columns">
      <section className="notification-card event-card">
        <div className="notification-section-heading"><span className="notification-icon blue"><ClipboardCheck/></span><div><h2>Eventos y avisos</h2><p>Selecciona qué eventos deseas recibir.</p></div></div>
        <div className="event-table" role="table" aria-label="Preferencias por evento">
          <div className="event-row event-head" role="row"><span>Evento</span><span className={!settings.appChannelEnabled?"disabled-column":""}>App</span><span className={!settings.deviceChannelEnabled?"disabled-column":""}>Dispositivo</span><span className="disabled-column">Correo</span></div>
          {[...prefs].sort((a,b)=>["order","approval","rejection","credit","system","billing","stock"].indexOf(a.category)-["order","approval","rejection","credit","system","billing","stock"].indexOf(b.category)).map(item=>{const meta=eventMeta[item.category]||{title:labels[item.category]||item.category,help:"Aviso del sistema.",icon:Info,tone:"blue"};const Icon=meta.icon;return <div className="event-row" role="row" key={item.category}><div className="event-name"><span className={`notification-icon ${meta.tone}`}><Icon/></span><div><b>{meta.title}</b><small>{meta.help}</small></div></div><span className={!settings.appChannelEnabled?"disabled-column":""}><Toggle small checked={item.appEnabled} disabled={!settings.appChannelEnabled} label={`${meta.title} en la aplicación`} onChange={v=>changePref(item.category,"appEnabled",v)}/></span><span className={!settings.deviceChannelEnabled?"disabled-column":""}><Toggle small checked={item.deviceEnabled} disabled={!settings.deviceChannelEnabled} label={`${meta.title} en el dispositivo`} onChange={v=>changePref(item.category,"deviceEnabled",v)}/></span><span className="disabled-column"><Toggle small checked={false} disabled label={`${meta.title} por correo`} onChange={()=>{}}/></span></div>})}
        </div>
      </section>
      <div className="notification-side">
        <section className="notification-card devices-summary"><div className="notification-section-heading"><span className="notification-icon cyan"><Smartphone/></span><div><h2>Mis dispositivos</h2><p>{settings.deviceChannelEnabled?`${activeDevices} dispositivo${activeDevices===1?"":"s"} activo${activeDevices===1?"":"s"}.`:"Recepción pausada; tus dispositivos se conservaron."}</p></div></div><button className="notification-link" onClick={openDevices}>Administrar dispositivos <ChevronRight/></button>{settings.deviceChannelEnabled&&Notification.permission!=="granted"&&<button className="activate-device" onClick={register} disabled={busy}>Activar en este dispositivo</button>}</section>
        <section className="notification-card more-options"><div className="notification-section-heading"><span className="notification-icon violet"><SlidersHorizontal/></span><div><h2>Más opciones</h2><p>Personaliza cómo recibes los avisos.</p></div></div>
          <OptionRow icon={Clock3} title="No molestar" help="Silencia avisos externos en el horario elegido."><Toggle checked={settings.doNotDisturb} label="No molestar" onChange={v=>setSettings(s=>({...s,doNotDisturb:v}))}/></OptionRow>
          <div className={`quiet-settings${settings.doNotDisturb?" open":""}`} aria-hidden={!settings.doNotDisturb}><div><label>Desde<input type="time" value={settings.quietFrom} onChange={e=>setSettings(s=>({...s,quietFrom:e.target.value}))}/></label><label>Hasta<input type="time" value={settings.quietUntil} onChange={e=>setSettings(s=>({...s,quietUntil:e.target.value}))}/></label></div><div className="weekday-picker" aria-label="Días de No molestar">{[["1","L"],["2","M"],["3","X"],["4","J"],["5","V"],["6","S"],["7","D"]].map(([n,l])=><button type="button" className={settings.quietDays.includes(n)?"selected":""} onClick={()=>toggleDay(n)} key={n}>{l}</button>)}</div><small>Zona horaria: Lima, Perú</small></div>
          <OptionRow icon={settings.soundEnabled?Volume2:VolumeX} title="Sonido de notificación" help="Reproduce un sonido al recibir un aviso."><div className="option-actions"><Toggle checked={settings.soundEnabled} disabled={!settings.appChannelEnabled} label="Sonido" onChange={v=>setSettings(s=>({...s,soundEnabled:v}))}/>{settings.soundEnabled&&settings.appChannelEnabled&&<button className="test-sound" onClick={testSound}>Probar</button>}</div></OptionRow>
          <OptionRow icon={LockKeyhole} title="Privacidad en pantalla bloqueada" help="Muestra detalles en el aviso del dispositivo."><Toggle checked={settings.showDetailsOnLock} disabled={!settings.deviceChannelEnabled} label="Privacidad" onChange={v=>setSettings(s=>({...s,showDetailsOnLock:v}))}/></OptionRow>
          <OptionRow icon={Smartphone} title="Avisos después de cerrar sesión" help="Continúa en tus dispositivos autorizados."><Toggle checked={settings.continueAfterLogout} disabled={!settings.deviceChannelEnabled} label="Después de cerrar sesión" onChange={v=>setSettings(s=>({...s,continueAfterLogout:v}))}/></OptionRow>
        </section>
      </div>
    </div>
    <div className="notification-footer"><button className="secondary" onClick={cancel} disabled={!dirty||busy}>Cancelar</button><button onClick={save} disabled={!dirty||!valid||busy}>Guardar cambios</button></div>
  </div>;
}
function OptionRow({icon:Icon,title,help,children}:{icon:LucideIcon;title:string;help:string;children:React.ReactNode}){return <div className="notification-option"><span className="notification-icon"><Icon/></span><div><b>{title}</b><small>{help}</small></div>{children}</div>}

function SystemInfoCard({icon,title,description,children}:{icon:string;title:string;description:string;children:React.ReactNode}){return <SettingsCard className="settings-full settings-info-card" icon={icon} title={title} description={description}><div className="settings-info-list">{children}</div></SettingsCard>}
function InfoRow({title,text}:{title:string;text:string}){return <div><span><b>{title}</b><small>{text}</small></span></div>}
function SettingsHome({
  query,
  setQuery,
  open,
  user,
  portfolioAccess,
  navigate,
}: {
  query: string;
  setQuery: (value: string) => void;
  open: (section: SettingsSection) => void;
  user:any;
  portfolioAccess:boolean;
  navigate:(view:string)=>void;
}) {
  const normalized = query.trim().toLocaleLowerCase("es");
  const userCard={id:"users",icon:"US",title:"Usuarios y permisos",description:"Gestiona usuarios, roles y accesos de la aplicación.",tone:"violet"};
  const visibleSections = settingsSections.filter((item) => item.id !== "privacy" && item.id !== "preferences" && (item.id==="portfolio"?portfolioAccess:(!["maintenance","historical-sales","tracking-layout"].includes(item.id) || user.role === "Admin")));
  const cards: any[] = [
    visibleSections[0],
    ...(user.role === "Admin" ? [userCard] : []),
    ...visibleSections.slice(1),
  ];
  const visible = cards.filter(
    (item) =>
      !normalized ||
      `${item.title} ${item.description}`
        .toLocaleLowerCase("es")
        .includes(normalized),
  );
  return (
    <>
      <header className="settings-home-hero">
        <div className="settings-home-copy">
          <div className="settings-home-title">
            <span>
              <SettingsIcon name="CF" />
            </span>
            <div>
              <h1>Configuración</h1>
              <p>
                Administra y personaliza el funcionamiento de la aplicación.
              </p>
            </div>
          </div>
          <label className="settings-search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6" />
              <path d="m16 16 4 4" />
            </svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar en configuración..."
              aria-label="Buscar en configuración"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                aria-label="Limpiar búsqueda"
              >
                ×
              </button>
            )}
          </label>
        </div>
        <SettingsIllustration />
      </header>
      <div className="settings-home-grid">
        {visible.map((item) => (
          <button
            className="settings-home-card"
            key={item.id}
            onClick={() => item.id==="users"?navigate("users"):open(item.id)}
          >
            <span className={`settings-card-icon ${item.tone}`}>
              <SettingsIcon name={item.icon} />
            </span>
            <span>
              <b>{item.title}</b>
              <small>{item.description}</small>
            </span>
            <i aria-hidden="true">›</i>
          </button>
        ))}
        {!visible.length && (
          <div className="settings-search-empty">
            <b>Sin resultados</b>
            <span>No encontramos una configuración con ese nombre.</span>
          </div>
        )}
      </div>
    </>
  );
}
function SettingsIllustration({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`settings-illustration ${compact ? "compact" : ""}`}
      aria-hidden="true"
    >
      <i className="illustration-cloud" />
      <i className="illustration-plant">
        <b />
        <em />
      </i>
      <span className="illustration-screen">
        <i />
        <SettingsIcon name="CF" />
      </span>
      <b className="illustration-base" />
    </div>
  );
}
function SettingsIcon({ name }: { name: string }) {
  const icons: Record<string, LucideIcon> = {
    CF: Settings,
    US: UsersRound,
    PF: Layers3,
    IN: Database,
    PA: SlidersHorizontal,
    MA: FileText,
    AB: Info,
    CU: UserRound,
    NO: Bell,
    DI: MonitorSmartphone,
    AP: Palette,
    PR: ShieldCheck,
    SE: LockKeyhole,
  };
  const Icon = icons[name] || Settings;
  return (
    <Icon aria-hidden="true" strokeWidth={1.8} />
  );
}
function SettingsCard({
  className = "",
  icon,
  title,
  description,
  children,
}: {
  className?: string;
  icon: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <article className={`settings-card ${className}`}>
      <header>
        <span aria-hidden="true">
          <SettingsIcon name={icon} />
        </span>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      </header>
      <div className="settings-card-body">{children}</div>
    </article>
  );
}
function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <small>{label}</small>
      <b>{value}</b>
    </div>
  );
}
function roleName(role: string) {
  return role === "Admin"
    ? "Administrador"
    : role === "Approver"
      ? "Aprobador"
      : role === "Billing"
        ? "Facturación"
        : "Vendedor";
}
function categoryHelp(category: string) {
  return category === "order"
    ? "Nuevas órdenes asignadas"
    : category === "approval"
      ? "Decisiones y órdenes aprobadas"
      : category === "rejection"
        ? "Órdenes rechazadas"
        : category === "billing"
          ? "Eventos de facturación"
          : category === "credit"
            ? "Eventos de crédito"
            : category === "stock"
              ? "Actualizaciones de inventario"
              : "Avisos importantes del sistema";
}
function platformName() {
  const agent=navigator.userAgent;
  const system=/iPhone|iPad/i.test(agent)?"iOS / iPadOS":/Android/i.test(agent)?"Android":/Windows/i.test(agent)?"Windows":/Mac OS/i.test(agent)?"macOS":/Linux/i.test(agent)?"Linux":navigator.platform||"Sistema";
  const browser=/Edg\//i.test(agent)?"Edge":/Firefox\//i.test(agent)?"Firefox":/Chrome\//i.test(agent)?"Chrome":/Safari\//i.test(agent)?"Safari":"Navegador";
  return `${system} · ${browser}`;
}
function deviceName() {
  const agent=navigator.userAgent;
  const browser=/Edg\//i.test(agent)?"Edge":/Firefox\//i.test(agent)?"Firefox":/Chrome\//i.test(agent)?"Chrome":/Safari\//i.test(agent)?"Safari":"navegador";
  return /Android|iPhone|iPad/i.test(agent)?`Mi celular · ${browser}`:`Mi computadora · ${browser}`;
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-PE", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value + (/Z$|[+-]\d\d:\d\d$/.test(value) ? "" : "Z")));
}
