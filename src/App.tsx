import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/Index";
import Game from "./pages/Game";
import Leaderboard from "./pages/Leaderboard";
import Settings from "./pages/Settings";
import Shop from "./pages/Shop";
import NotFound from "./pages/NotFound";

const STORAGE_RESET_VERSION_KEY = "echo-dodge-storage-reset-v1";

if (typeof window !== "undefined") {
  const hasReset = localStorage.getItem(STORAGE_RESET_VERSION_KEY);
  if (!hasReset) {
    localStorage.removeItem("echo-dodge-best");
    localStorage.removeItem("echo-dodge-best-wave");
    localStorage.removeItem("echo-dodge-leaderboard");
    localStorage.setItem(STORAGE_RESET_VERSION_KEY, "done");
  }
}

const queryClient = new QueryClient();

const App = () => {
  useEffect(() => {
    const handleFullscreenToggle = async (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "f") return;

      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }

      e.preventDefault();

      if (!document.fullscreenElement) {
        try {
          await document.documentElement.requestFullscreen();
        } catch {
          // no-op
        }
      } else {
        try {
          await document.exitFullscreen();
        } catch {
          // no-op
        }
      }
    };

    window.addEventListener("keydown", handleFullscreenToggle);
    return () => window.removeEventListener("keydown", handleFullscreenToggle);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/game" element={<Game />} />
            <Route path="/leaderboard" element={<Leaderboard />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/shop" element={<Shop />} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;
