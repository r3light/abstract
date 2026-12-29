import Chat from './chat'
import './v2chat-bridge.css'

export function ChatView({ onOpenProfile }: { onOpenProfile: () => void }) {
  return (
    <div className="v2chat-host">
      <Chat onNavigate={() => {}} onOpenProfile={onOpenProfile} />
    </div>
  )
}
