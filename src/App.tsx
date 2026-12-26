import { useEffect, useSyncExternalStore } from "react";
import { Shell } from "./ui/Shell";
import { Overview } from "./pages/Overview";
import { Inbox, InvoiceDetail } from "./pages/Inbox";
import { AuditRoom, Approvals, Suppliers, SupplierDetail, Reports, ReportDetail } from "./pages/Other";
import { Settings } from "./pages/Settings";
import { Payments } from "./pages/Payments";
import { Orders } from "./pages/Orders";
import { Tax } from "./pages/Tax";
import { Ask } from "./pages/Ask";
import { Splash } from "./three/Splash";
import { useStore } from "./store";

function useHash() {
  return useSyncExternalStore(
    (cb) => (addEventListener("hashchange", cb), () => removeEventListener("hashchange", cb)),
    () => location.hash.slice(1) || "/",
  );
}

const TITLES: Record<string, string> = { "": "Overview", inbox: "Inbox", audit: "Audit room", approvals: "Approvals", payments: "Payments", orders: "Purchase orders", tax: "Tax & filing", ask: "Ask your invoices", suppliers: "Suppliers", reports: "Reports", settings: "Settings" };

export default function App() {
  const hash = useHash();
  const [path, qs = ""] = hash.split("?");
  const parts = path.split("/").filter(Boolean);
  const query = new URLSearchParams(qs);
  const first = parts[0] ?? "";
  const numbers = useStore((s) => s.prefs.numbers);
  useEffect(() => {
    document.title = `${TITLES[first] ?? "Vouch"} · Vouch`;
    window.scrollTo({ top: 0 });
  }, [path, first]);

  let page: React.ReactNode;
  switch (parts[0]) {
    case undefined:
      page = <Overview />;
      break;
    case "inbox":
      page = parts[1] ? <InvoiceDetail id={decodeURIComponent(parts[1])} /> : <Inbox query={query} />;
      break;
    case "audit":
      page = <AuditRoom />;
      break;
    case "approvals":
      page = <Approvals />;
      break;
    case "suppliers":
      page = parts[1] ? <SupplierDetail taxId={parts[1]} /> : <Suppliers />;
      break;
    case "reports":
      page = parts[1] ? <ReportDetail id={parts[1]} /> : <Reports />;
      break;
    case "settings":
      page = <Settings />;
      break;
    case "payments":
      page = <Payments />;
      break;
    case "orders":
      page = <Orders />;
      break;
    case "tax":
      page = <Tax />;
      break;
    case "ask":
      page = <Ask />;
      break;
    default:
      page = (
        <div className="page">
          <h1>Page not found</h1>
        </div>
      );
  }
  return (
    <>
    <Splash />
    <Shell path={path}>
      <div key={path + numbers} className="page-anim">
        {page}
      </div>
    </Shell>
    </>
  );
}
