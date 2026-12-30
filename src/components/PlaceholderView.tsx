import { MessageSquare, FolderKanban } from 'lucide-react';

interface PlaceholderViewProps {
  type: 'chat' | 'project';
}

export function PlaceholderView({ type }: PlaceholderViewProps) {
  const isChat = type === 'chat';
  const Icon = isChat ? MessageSquare : FolderKanban;

  return (
    <div className="max-w-2xl mx-auto py-14 sm:py-20 animate-fade-in">
      <div className="rounded-2xl border border-slate-800 bg-[#11161f] px-6 py-16 text-center">
        <div className="w-12 h-12 rounded-xl bg-slate-800/80 border border-slate-700/80 text-emerald-400 flex items-center justify-center mx-auto mb-5">
          <Icon className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="font-display text-xl sm:text-2xl font-semibold text-slate-100">
          {isChat ? 'Chat — Coming Soon' : 'Project — Coming Soon'}
        </h1>
        <p className="text-sm text-slate-400 mt-2.5 max-w-md mx-auto leading-relaxed">
          {isChat
            ? 'Real-time team messaging channels and direct threads will be added here in a future update.'
            : 'Shared project boards, milestones, and task tracking will be added here in a future update.'}
        </p>
      </div>
    </div>
  );
}
