import { Component, type ErrorInfo, type ReactNode } from "react";
import { api } from "../lib/api";

interface Props {
  /** Where the boundary sits, for the log ("app", "view:library", "chat"…). */
  name: string;
  children: ReactNode;
  /** Custom fallback; gets the error and a reset callback. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
}

interface State {
  error: Error | null;
}

/** Catches render errors so one broken view doesn't blank the whole window. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const stack = (info.componentStack || "").split("\n").slice(0, 8).join(" | ");
    void api.diagLog("error", `render error in ${this.props.name}: ${error.message} | ${stack}`).catch(() => {});
  }

  reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(error, this.reset);
    return <DefaultFallback error={error} reset={this.reset} />;
  }
}

function DefaultFallback({ error, reset }: { error: Error; reset: () => void }) {
  // No i18n hook here: the provider itself may be what failed.
  const lang = document.documentElement.lang;
  const text =
    lang === "en"
      ? { title: "Something went wrong in this view", retry: "Try again", reload: "Reload Kero" }
      : lang === "ja"
        ? { title: "この画面でエラーが発生しました", retry: "再試行", reload: "Kero を再読み込み" }
        : lang === "ko"
          ? { title: "이 화면에서 오류가 발생했습니다", retry: "다시 시도", reload: "Kero 새로 고침" }
          : { title: "这个页面出错了", retry: "重试", reload: "重新加载 Kero" };
  return (
    <div className="error-fallback">
      <h3>{text.title}</h3>
      <pre>{error.message}</pre>
      <div className="inline-row">
        <button className="btn primary" onClick={reset}>
          {text.retry}
        </button>
        <button className="btn ghost" onClick={() => window.location.reload()}>
          {text.reload}
        </button>
      </div>
    </div>
  );
}
