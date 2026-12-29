import Chat from './chat'

export function ChatView({ onOpenProfile }: { onOpenProfile: () => void }) {
  return (
    <div className="v2chat-host" style={{ width: '100%', height: '100%', minHeight: 0, overflow: 'hidden' }}>
      <Chat onNavigate={() => {}} onOpenProfile={onOpenProfile} />
    </div>
  )
}
