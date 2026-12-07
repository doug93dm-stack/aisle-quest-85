import { Component, type ErrorInfo, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import Index from "./pages/Index.tsx";
import Auth from "./pages/Auth.tsx";
import NotFound from "./pages/NotFound.tsx";
import SwUpdateBanner from "./components/SwUpdateBanner";

const queryClient = new QueryClient();

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { session, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading...</div>;
  if (!session) return <Navigate to="/auth" replace />;
  return <>{children}</>;
};

/**
 * App-level error boundary (P1-14). Previously only MapErrorBoundary
 * existed, scoped to the store map inside GroceryList — a render crash
 * anywhere else took down the whole app with a blank screen. This
 * boundary wraps all app content and renders a friendly fallback with
 * a retry action (reset the boundary) and a full reload.
 */
export class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("App error:", error, info);
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background p-6">
          <div role="alert" className="w-full max-w-sm rounded-xl border bg-card p-6 text-center shadow-lg">
            <p className="mb-1 text-lg font-semibold text-foreground">Something went wrong</p>
            <p className="mb-4 text-sm text-muted-foreground">
              ShopMap hit an unexpected error. Your lists are safe — try loading the app again.
            </p>
            <div className="flex flex-col gap-2">
              <Button onClick={this.handleRetry}>Try again</Button>
              <Button variant="outline" onClick={() => window.location.reload()}>
                Reload page
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppErrorBoundary>
        <TooltipProvider delayDuration={200} skipDelayDuration={500}>
          <Sonner />
          <SwUpdateBanner />
          <BrowserRouter>
            <AuthProvider>
              <Routes>
                <Route path="/auth" element={<Auth />} />
                <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </AuthProvider>
          </BrowserRouter>
        </TooltipProvider>
      </AppErrorBoundary>
    </QueryClientProvider>
  );
}

export default App;
