import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface MapErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface MapErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export default class MapErrorBoundary extends Component<
  MapErrorBoundaryProps,
  MapErrorBoundaryState
> {
  state: MapErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): MapErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Terjadi kesalahan saat merender peta jaringan.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[HydroTwin MapErrorBoundary]', error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#09101c] p-6">
          <div className="max-w-md rounded-lg border border-red-500/40 bg-[#0b111d] p-5 text-center shadow-xl">
            <AlertTriangle className="mx-auto h-8 w-8 text-red-400" />
            <h2 className="mt-3 text-sm font-semibold text-slate-100">
              Peta mengalami kesalahan tampilan
            </h2>
            <p className="mt-1.5 break-words font-mono text-xs text-red-300">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Muat Ulang Peta
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
