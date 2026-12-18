import { useEffect, useRef, useState } from "react";
import { CommercialAnalysis, Dashboard, NavIcon } from "./Dashboard";
import { OrdersModule } from "./OrdersModule";
import { ClientsModule, SellersModule, StockModule } from "./EntityModules";
import { UsersModule } from "./UsersModule";
import { NotificationBell } from "./NotificationBell";
import { SettingsModule } from "./SettingsModule";
import { UnmetDemandReport } from "./UnmetDemandReport";
import { MonthlySalesTracking } from "./MonthlySalesTracking";
import { CommercialPortfolio } from "./CommercialPortfolio";
import { SalesCodeConfiguration } from "./SalesCodeConfiguration";
import { ToastHost, showToast } from "./Toast";
const api = async (path: string, init?: RequestInit, silent = false) => {
  const r = await fetch("/api" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) {
    const message = data?.message || "No se pudo completar la acción.";
    if (!silent) showToast(message, "error");
    throw Error(message);
  }
  if (r.status !== 204 && data === null) {
    const message = "El servidor no devolvió una respuesta válida.";
    if (!silent) showToast(message, "error");
    throw Error(message);
  }
  return data;
};
export function AppShell() {
  const accountRef = useRef<HTMLDivElement>(null);
  const [user, setUser] = useState<any>(),
    [view, setView] = useState("dashboard"),
    [userMenuOpen, setUserMenuOpen] = useState(false),
    [mobileMenuOpen, setMobileMenuOpen] = useState(false),
    [openMenu,setOpenMenu]=useState<"orders"|"commercial"|"admin"|null>(null),
    [portfolioAccess,setPortfolioAccess]=useState(false),
    [orderStart,setOrderStart]=useState(0);
  useEffect(() => {
    api("/auth/me", undefined, true)
      .then(setUser)
      .catch(() => {});
  }, []);
  useEffect(()=>{
    if(!user)return;
    fetch("/api/commercial-portfolio/access").then(response=>response.ok?response.json():null)
      .then(result=>setPortfolioAccess(!!result?.read)).catch(()=>setPortfolioAccess(false));
  },[user]);
  useEffect(()=>{
    const restore=(event:PopStateEvent)=>setView(event.state?.airyView||"dashboard");
    window.addEventListener("popstate",restore);
    return()=>window.removeEventListener("popstate",restore);
  },[]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
        setOpenMenu(null);
        setUserMenuOpen(false);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node))
        setUserMenuOpen(false);
      if (!(e.target as Element).closest?.(".nav-group")) setOpenMenu(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", outside);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    document.body.classList.toggle(
      "compact-ui",
      localStorage.getItem("demo.density") === "compact",
    );
  }, []);
  useEffect(() => {
    if (!user) return;
    const url = new URL(location.href),
      number = url.searchParams.get("orderNumber"),
      orderId = url.searchParams.get("orderId");
    if (orderId && /^[1-9]\d{0,9}$/.test(orderId)) {
      sessionStorage.setItem("demo.openOrderId", orderId);
      setView("orders");
      url.searchParams.delete("orderId");
      history.replaceState({}, "", url.pathname + url.search + url.hash);
      return;
    }
    if (number) {
      sessionStorage.setItem("demo.openOrder", number);
      setView("orders");
      url.searchParams.delete("orderNumber");
      history.replaceState({}, "", url.pathname + url.search + url.hash);
      window.setTimeout(
        () =>
          window.dispatchEvent(
            new CustomEvent("demo:open-order", { detail: number }),
          ),
        120,
      );
    }
  }, [user]);
  if (!user)
    return (
      <>
        <ToastHost />
        <Login done={setUser} />
      </>
    );
  const navigateTo = (requested: string) => {
    const next=requested==="new-order"?"orders":requested;
    setOrderStart(requested==="new-order"?value=>value+1:0);
    if(next!==view)history.pushState({airyView:next},"");
    setView(next);
    setMobileMenuOpen(false);
    setOpenMenu(null);
    setUserMenuOpen(false);
  };
  const isCommercial=["analysis","tracking","clients","portfolio","sellers","codes","stock"].includes(view);
  const isAdministration=view==="users"||view.startsWith("admin-");
  const isAccount=view.startsWith("account-");
  const orderItems=[
    {view:"orders",label:"Pedidos"},
    ...((user.role==="Admin"||user.role==="Seller")?[{view:"unmet-demand",label:"Demanda no atendida"}]:[]),
  ];
  const commercialItems=[
    {view:"analysis",label:"Análisis comercial"},
    ...((user.role==="Admin"||user.role==="Seller")?[{view:"tracking",label:"Seguimiento mensual"},{view:"clients",label:"Clientes"}]:[]),
    ...(portfolioAccess?[{view:"portfolio",label:"Distribución de clientes"}]:[]),
    ...(user.role==="Admin"?[{view:"sellers",label:"Vendedores"},{view:"codes",label:"Códigos y canales comerciales"}]:[]),
    ...((user.role==="Admin"||user.role==="Seller")?[{view:"stock",label:"Stock"}]:[]),
  ];
  const adminItems=[
    {view:"users",label:"Usuarios y permisos"},
    {view:"admin-retail",label:"Configuración Retail"},
    {view:"admin-history",label:"Fuentes e histórico"},
    {view:"admin-tracking",label:"Diseño del seguimiento"},
    {view:"admin-integrations",label:"Integraciones"},
    {view:"admin-maintenance",label:"Respaldos y mantenimiento"},
  ];
  const group=(id:"orders"|"commercial"|"admin",label:string,active:boolean,items:{view:string;label:string;hint?:string}[])=><div className={`nav-group ${active?"on":""}`}>
    <button type="button" className="nav-group-trigger" aria-expanded={openMenu===id} onClick={()=>setOpenMenu(openMenu===id?null:id)}>
      <NavIcon name={id==="orders"?"orders":id==="commercial"?"layers":"settings"} size={16}/><span>{label}</span><b aria-hidden="true">⌄</b>
    </button>
    {openMenu===id&&<div className="nav-group-menu" role="menu" aria-label={label}>
      {items.map(item=><button type="button" role="menuitem" key={item.view} className={view===item.view?"active":""} onClick={()=>navigateTo(item.view)}>
        <span>{item.label}</span>{item.hint&&<small>{item.hint}</small>}
      </button>)}
    </div>}
  </div>;
  const logout = () =>
    api("/auth/logout", { method: "POST" }).then(() => location.reload());
  return (
    <div className="airy-app top-layout">
      <ToastHost />
      <header className="top-navigation">
        <a className="app-logo-link" href="/" aria-label="LC Group - Inicio">
          <img
            className="theme-logo theme-logo-light"
            src="/branding/logolcgroup.png"
            alt="LC Group"
          />
          <img
            className="theme-logo theme-logo-dark"
            src="/branding/logolcgroup-white.png"
            alt=""
            aria-hidden="true"
          />
        </a>
        <button
          className={`mobile-menu-toggle ${mobileMenuOpen ? "open" : ""}`}
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          aria-label="Abrir menú"
          aria-expanded={mobileMenuOpen}
        >
          <i />
          <i />
          <i />
        </button>
        <span className="mobile-title">Gestión comercial</span>
        <nav
          className={`top-links ${mobileMenuOpen ? "mobile-open" : ""}`}
          aria-label="Navegación principal"
        >
          <div className="mobile-nav-head">
            <b>Menú principal</b>
            <button
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Cerrar menú"
            >
              ×
            </button>
          </div>
          <button
            onClick={() => navigateTo("dashboard")}
            className={view === "dashboard" ? "on" : ""}
          >
            <NavIcon name="grid" size={16} />
            <span>Inicio</span>
          </button>
          {group("orders","Pedidos",view==="orders"||view==="new-order"||view==="unmet-demand",orderItems)}
          {commercialItems.length>0&&group("commercial","Comercial",isCommercial,commercialItems)}
          {user.role==="Admin"&&group("admin","Administración",isAdministration,adminItems)}
        </nav>
        <div className="top-actions">
          <NotificationBell
            onOpenOrder={(number) => {
              sessionStorage.setItem("demo.openOrder", number);
              setView("orders");
              window.setTimeout(
                () =>
                  window.dispatchEvent(
                    new CustomEvent("demo:open-order", { detail: number }),
                  ),
                50,
              );
            }}
          />
          <div className="account-menu" ref={accountRef}>
            <button
              className="account-trigger"
              onClick={() => setUserMenuOpen(!userMenuOpen)}
              aria-expanded={userMenuOpen}
              aria-label={`Cuenta de ${user.user}`}
            >
              <span className="account-avatar" aria-hidden="true">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4.5 21v-1.5a7.5 7.5 0 0 1 15 0V21" />
                </svg>
              </span>
              <span className="account-identity">
                <strong>{user.user}</strong>
                <small>
                  {user.role === "Admin"
                    ? "Administrador"
                    : user.role === "Approver"
                      ? "Aprobador"
                      : user.role === "Billing"
                        ? "Facturación"
                        : user.role === "Warehouse"
                          ? "Almacén"
                          : "Vendedor"}
                </small>
              </span>
              <svg
                className="account-chevron"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <path d="m7 10 5 5 5-5" />
              </svg>
            </button>
            {userMenuOpen && (
              <div className="account-dropdown">
                <div>
                  <b>{user.user}</b>
                  <small>Sesión activa</small>
                </div>
                <nav aria-label="Mi cuenta">
                  <button className={view==="account-profile"?"active":""} onClick={()=>navigateTo("account-profile")}>Mi cuenta</button>
                  <button className={view==="account-notifications"?"active":""} onClick={()=>navigateTo("account-notifications")}>Notificaciones</button>
                  <button className={view==="account-devices"?"active":""} onClick={()=>navigateTo("account-devices")}>Dispositivos</button>
                  <button className={view==="account-appearance"?"active":""} onClick={()=>navigateTo("account-appearance")}>Apariencia</button>
                  <button className={view==="account-privacy"?"active":""} onClick={()=>navigateTo("account-privacy")}>Privacidad</button>
                  <button className={view==="account-security"?"active":""} onClick={()=>navigateTo("account-security")}>Seguridad</button>
                  <button className={view==="account-about"?"active":""} onClick={()=>navigateTo("account-about")}>Acerca de Airy</button>
                </nav>
                <button onClick={logout}>Cerrar sesión</button>
              </div>
            )}
          </div>
        </div>
      </header>
      {mobileMenuOpen && (
        <button
          className="mobile-nav-backdrop"
          aria-label="Cerrar menú"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}
      <main className="airy-main top-main">
        {view === "dashboard" ? (
          <Dashboard user={user} navigate={navigateTo} onNewOrder={()=>{setOrderStart(value=>value+1);setView("orders")}} />
        ) : view === "analysis" ? (
          <CommercialAnalysis role={user.role} navigate={navigateTo} />
        ) : view === "orders" ? (
          <OrdersModule key={`orders-${orderStart}`} user={user} startOpen={orderStart>0} />
        ) : view === "tracking" ? (
          <MonthlySalesTracking />
        ) : view === "clients" ? (
          <ClientsModule role={user.role} />
        ) : view === "portfolio" ? (
          <CommercialPortfolio initialSeller={Number(sessionStorage.getItem("airy.portfolio.seller"))||undefined}/>
        ) : view === "sellers" ? (
          <SellersModule />
        ) : view === "codes" ? (
          <div className="navigation-module-host"><SalesCodeConfiguration close={()=>navigateTo("dashboard")} saved={()=>{}}/></div>
        ) : view === "users" ? (
          <UsersModule openPortfolio={sellerId=>{sessionStorage.setItem("airy.portfolio.seller",String(sellerId));navigateTo("portfolio")}}/>
        ) : view === "stock" ? (
          <StockModule role={user.role} />
        ) : view === "unmet-demand" ? (
          <UnmetDemandReport />
        ) : view.startsWith("admin-") && user.role==="Admin" ? (
          <SettingsModule key={view} user={user} onLogout={logout} navigate={navigateTo} mode="admin" onBack={()=>navigateTo("dashboard")} initialSection={view==="admin-retail"?"parameters":view==="admin-history"?"historical-sales":view==="admin-tracking"?"tracking-layout":view==="admin-integrations"?"integrations":"maintenance"}/>
        ) : isAccount ? (
          <SettingsModule key={view} user={user} onLogout={logout} navigate={navigateTo} mode="account" onBack={()=>navigateTo("dashboard")} initialSection={view==="account-profile"?"account":view==="account-notifications"?"notifications":view==="account-devices"?"devices":view==="account-appearance"?"appearance":view==="account-privacy"?"privacy":view==="account-security"?"security":"about"}/>
        ) : <Dashboard user={user} navigate={navigateTo} onNewOrder={()=>{setOrderStart(value=>value+1);setView("orders")}}/>}
      </main>
    </div>
  );
}
function Login({ done }: { done: (x: any) => void }) {
  const [u, setU] = useState("admin"),
    [p, setP] = useState(""),
    [e, setE] = useState("");
  return (
    <div className="login">
      <form
        onSubmit={async (x) => {
          x.preventDefault();
          try {
            done(
              await api("/auth/login", {
                method: "POST",
                body: JSON.stringify({ userName: u, password: p }),
              }),
            );
          } catch {
            setE("Usuario o contraseña incorrectos.");
          }
        }}
      >
        <img
          className="login-logo theme-logo-light"
          src="/branding/logolcgroup.png"
          alt="LC Group"
        />
        <img
          className="login-logo theme-logo-dark"
          src="/branding/logolcgroup-white.png"
          alt=""
          aria-hidden="true"
        />
        <h1>Bienvenido</h1>
        <p>Ingresa al entorno de demostración.</p>
        <label>
          Usuario
          <input value={u} onChange={(x) => setU(x.target.value)} />
        </label>
        <label>
          Contraseña
          <input
            type="password"
            value={p}
            onChange={(x) => setP(x.target.value)}
          />
        </label>
        {e && <div className="error">{e}</div>}
        <button>Iniciar sesión</button>
      </form>
    </div>
  );
}
