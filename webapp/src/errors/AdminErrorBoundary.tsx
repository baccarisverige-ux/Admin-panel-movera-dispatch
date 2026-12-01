import { Component, type ReactNode } from "react";
import { tr } from "../i18n";
import { adminTrace } from "./adminTrace";

/**
 * Contract v0.18.193 (contract.json#diagnosticTrace.admin_panel; owner 2026-11-29 "add log for admin itself!"): the
 * panel's React error boundary. A render error is traced (its type name only) and the trace goes to Crashes & errors ›
 * Admin panel; the panel shows one short line with Reload instead of a white page.
 */
export class AdminErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    adminTrace.error("render_error", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p className="state-line" role="alert" data-testid="admin-render-error">
        {tr("Something went wrong in the panel.")}{" "}
        <button data-command="admin.ui.retry" type="button" className="link-action" onClick={() => window.location.reload()}>
          {tr("Reload")}
        </button>
      </p>
    );
  }
}
