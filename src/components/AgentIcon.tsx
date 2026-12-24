import { Compass, Eye, Scales, MagnifyingGlass, PenNib, ArrowsLeftRight } from "@phosphor-icons/react";
import type { AgentName } from "../../lib/schema";

export const AGENTS: Record<AgentName, { Icon: typeof Eye; role: string; roleHi: string; kind: "ai" | "code" }> = {
  Orchestrator: { Icon: Compass, role: "Plans the run, enforces limits, owns the verdict", roleHi: "योजना", kind: "code" },
  Reader: { Icon: Eye, role: "Vision model: turns each PDF or photo into checked JSON", roleHi: "पढ़ता है", kind: "ai" },
  Checker: { Icon: Scales, role: "Pure code: tax rules for 8 regions, no AI, every number computed", roleHi: "जाँचता है", kind: "code" },
  Matcher: { Icon: ArrowsLeftRight, role: "Pure code: matches each invoice to its purchase order and what was delivered", roleHi: "मिलान करता है", kind: "code" },
  Investigator: { Icon: MagnifyingGlass, role: "Tool-using agent: re-reads flagged invoices, tells real errors from misreads", roleHi: "खोजता है", kind: "ai" },
  Reporter: { Icon: PenNib, role: "Writes the plain-English memo; cannot change the verdict", roleHi: "लिखता है", kind: "ai" },
};

export function AgentIcon({ name, size = 20 }: { name: AgentName; size?: number }) {
  const { Icon } = AGENTS[name];
  return (
    <span className={`agent-icon agent-${name.toLowerCase()}`} aria-hidden="true">
      <Icon size={size} weight="duotone" />
    </span>
  );
}
