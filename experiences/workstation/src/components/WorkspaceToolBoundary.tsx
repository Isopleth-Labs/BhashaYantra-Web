import { Component, type ReactNode } from "react";
import { House, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";

interface Props {
  readonly children: ReactNode;
  readonly onReturnToTyping?: () => void;
}

/** A failed feature chunk must not take navigation or saved workspace data down. */
export class WorkspaceToolBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="workspace-tool-error" role="alert" aria-labelledby="workspace-tool-error-title">
      <h1 id="workspace-tool-error-title">This tool could not open</h1>
      <p>Your saved work has not been cleared. Check your connection, then reload the workstation to get the latest application files.</p>
      <div>
        <Button onClick={() => window.location.reload()}><RotateCw aria-hidden="true" />Reload workstation</Button>
        {this.props.onReturnToTyping && <Button variant="outline" onClick={this.props.onReturnToTyping}><House aria-hidden="true" />Start typing</Button>}
      </div>
    </section>;
  }
}
