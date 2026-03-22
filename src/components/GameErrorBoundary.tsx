import { Component, type ErrorInfo, type ReactNode } from "react";

interface GameErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface GameErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class GameErrorBoundary extends Component<GameErrorBoundaryProps, GameErrorBoundaryState> {
  state: GameErrorBoundaryState = {
    hasError: false,
    errorMessage: "Unknown error",
  };

  static getDerivedStateFromError(error: Error): GameErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "Unknown error",
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("GameErrorBoundary caught an error", error);
    console.error("GameErrorBoundary component stack", errorInfo?.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: "Unknown error" });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-svh flex items-center justify-center bg-background px-4">
        <div
          className="flex flex-col items-center gap-5 border-2 border-destructive bg-background/95 px-8 py-7"
          style={{ boxShadow: "0 0 18px hsl(0 80% 55% / 0.65), 0 0 36px hsl(0 80% 55% / 0.35)" }}
        >
          <h1
            className="font-pixel text-destructive text-base sm:text-lg"
            style={{ textShadow: "0 0 8px hsl(0 80% 55%), 0 0 18px hsl(0 80% 55% / 0.5)" }}
          >
            SYSTEM FAULT
          </h1>
          <p className="font-pixel text-neon-cyan text-[10px] sm:text-xs text-center leading-relaxed">
            The game hit an unexpected error.
            <br />
            Press RELOAD GAME to recover.
          </p>
          <p
            className="font-pixel text-[9px] sm:text-[10px] text-center leading-relaxed"
            style={{
              color: "hsl(0 0% 100% / 0.9)",
              textShadow: "0 0 4px hsl(0 0% 100% / 0.65)",
              maxWidth: "24rem",
              wordBreak: "break-word",
            }}
          >
            ERROR: {this.state.errorMessage}
          </p>
          <button
            onClick={this.handleReset}
            className="font-pixel text-xs sm:text-sm border-2 border-neon-green text-neon-green text-shadow-neon-green box-shadow-neon-green px-6 py-3 bg-background/60 hover:bg-neon-green hover:text-primary-foreground transition-colors duration-200 cursor-pointer"
          >
            RELOAD GAME
          </button>
        </div>
      </div>
    );
  }
}

export default GameErrorBoundary;
