"use client";

import React from "react";
import { Button, Banner } from "@/components/ui";

interface ErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Deliberately avoid logging raw error payloads or clinical context to console.
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6">
          <div className="w-full space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-6">
            <Banner tone="danger" title="Something went wrong">
              ILERA ran into an unexpected display error. No clinical data was saved by this screen.
              Reload to continue, or proceed with your manual clinical workflow.
            </Banner>
            <Button
              variant="primary"
              onClick={() => {
                this.setState({ hasError: false });
                window.location.reload();
              }}
            >
              Reload
            </Button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
