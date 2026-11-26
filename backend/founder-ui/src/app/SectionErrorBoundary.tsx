import { Component, type ErrorInfo, type ReactNode } from "react";

export class SectionErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("Founder dashboard section error", error, info); }
  render() { return this.state.error ? <div className="founder-state founder-state--error"><span>{this.state.error.message || "This section failed to render."}</span><button className="founder-button founder-button--secondary" onClick={() => this.setState({ error: null })}>Try again</button></div> : this.props.children; }
}
