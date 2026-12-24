import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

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
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'حدث خطأ غير متوقع أثناء الاتصال بحساب Google Drive.';
      if (this.state.message.includes('انتهت جلسة') || this.state.message.includes('401')) {
        friendly = 'انتهت جلسة Google Drive. أعد تحميل الصفحة وسجّل الدخول مجدداً.';
      } else if (this.state.message.includes('insufficient') || this.state.message.includes('403')) {
        friendly = 'صلاحية الوصول إلى Google Drive غير مكتملة. تأكد من منح الإذن عند تسجيل الدخول.';
      }
      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-[#F8FAFC] dark:bg-[#0B111A]">
          <div className="max-w-md w-full rounded-2xl border border-[#FCA5A5] bg-white dark:bg-[#131D2A] p-6 text-center space-y-4">
            <AlertTriangle className="w-10 h-10 mx-auto text-[#DC2626]" />
            <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              تنبيه في النظام
            </h2>
            <p className="text-sm text-[#475569] dark:text-[#94A3B8] leading-relaxed">
              {friendly}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F3B66] text-white text-sm font-bold cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
