import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected interface error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('NyayaSetu ErrorBoundary caught error:', error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-xl my-16 p-8 bg-surface-white border border-tier-critical/30 rounded-xl shadow-sm text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-tier-critical-bg flex items-center justify-center text-tier-critical">
            <AlertTriangle size={24} />
          </div>
          <h2 className="font-heading text-xl font-semibold text-court-brown">Unable to Render Workspace</h2>
          <p className="text-sm text-court-brown-light">{this.state.message}</p>
          <button
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-court-brown text-parchment text-sm font-medium hover:bg-court-brown-light transition-colors"
          >
            <RefreshCw size={15} />
            Retry View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
