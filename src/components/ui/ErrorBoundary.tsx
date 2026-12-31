"use client";

import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface Props {
  label?: string;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error.",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="rounded-lg border border-[var(--conflict-bd)] bg-[var(--conflict-bg)] p-4 text-sm text-[var(--conflict-fg)]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {this.props.label ?? "Panel"} could not render safely
              </p>
              <p className="mt-1 opacity-90 break-words">{this.state.message}</p>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: "" })}
                className="mt-3 inline-flex items-center gap-2 rounded-md border border-[var(--conflict-bd)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry panel
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
