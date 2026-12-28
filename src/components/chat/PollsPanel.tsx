import { BarChart3, Lock, Plus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { chatApi, isStaffRole, type ChatUser, type Poll } from './api'

export function PollsPanel({
  channelId,
  user,
  polls,
  onChange,
  onClose,
}: {
  channelId: string
  user: ChatUser | null
  polls: Poll[]
  onChange: (next: Poll[]) => void
  onClose: () => void
}) {
  const [creating, setCreating] = useState(false)
  const [question, setQuestion] = useState('')
  const [opts, setOpts] = useState(['', ''])
  const [err, setErr] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    const clean = opts.map((o) => o.trim()).filter(Boolean)
    if (!question.trim() || clean.length < 2) {
      setErr('Enter a question and at least 2 options.')
      return
    }
    setErr('')
    try {
      const created = await chatApi<Poll>(`/channels/${encodeURIComponent(channelId)}/polls`, {
        question: question.trim(),
        options: clean,
      })
      onChange([created, ...polls])
      setQuestion('')
      setOpts(['', ''])
      setCreating(false)
    } catch (ex) {
      setErr((ex as Error).message)
    }
  }

  async function vote(pollId: string, optionIndex: number) {
    try {
      const updated = await chatApi<Poll>(`/polls/${encodeURIComponent(pollId)}/vote`, { optionIndex })
      onChange(polls.map((p) => (p.id === updated.id ? updated : p)))
    } catch (ex) {
      setErr((ex as Error).message)
    }
  }

  async function closePoll(pollId: string) {
    try {
      const updated = await chatApi<Poll>(`/polls/${encodeURIComponent(pollId)}/close`, {})
      onChange(polls.map((p) => (p.id === updated.id ? updated : p)))
    } catch (ex) {
      setErr((ex as Error).message)
    }
  }

  return (
    <div className="chat-pins-bar" role="region" aria-label="Channel polls">
      <div className="chat-pins-head">
        <span><BarChart3 size={13} /> Polls ({polls.length})</span>
        <div className="sm-inline">
          {user && (
            <button type="button" className="chat-tool" title="New poll" onClick={() => setCreating((v) => !v)}>
              <Plus size={14} />
            </button>
          )}
          <button type="button" className="chat-tool" aria-label="Close polls" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
      </div>

      {err && <p className="chat-error">{err}</p>}

      {creating && (
        <form className="chat-poll-form" onSubmit={submit}>
          <input
            className="sm-field"
            placeholder="Ask a question..."
            value={question}
            maxLength={200}
            onChange={(e) => setQuestion(e.target.value)}
          />
          {opts.map((o, i) => (
            <input
              key={i}
              className="sm-field"
              placeholder={`Option ${i + 1}`}
              value={o}
              maxLength={80}
              onChange={(e) => setOpts((prev) => prev.map((v, idx) => (idx === i ? e.target.value : v)))}
            />
          ))}
          <div className="sm-inline">
            {opts.length < 6 && (
              <button type="button" className="chat-text-btn" onClick={() => setOpts((p) => [...p, ''])}>
                + Option
              </button>
            )}
            <button type="submit" className="chat-action">Create poll</button>
          </div>
        </form>
      )}

      {polls.length === 0 ? (
        <p className="chat-pins-empty">No polls yet in this channel.</p>
      ) : (
        <div className="chat-polls-list">
          {polls.map((poll) => {
            const canClose = user && !poll.closed && (poll.createdBy.id === user.id || isStaffRole(user.role))
            return (
              <div key={poll.id} className="chat-poll-card">
                <div className="chat-poll-head">
                  <strong>{poll.question}</strong>
                  <small>
                    {poll.closed && <><Lock size={11} /> Closed · </>}
                    {poll.totalVotes} vote{poll.totalVotes === 1 ? '' : 's'}
                  </small>
                </div>
                <div className="chat-poll-options">
                  {poll.options.map((opt, idx) => {
                    const pct = poll.totalVotes > 0 ? Math.round((opt.votes / poll.totalVotes) * 100) : 0
                    const active = poll.myVote === idx
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={poll.closed || !user}
                        className={`chat-poll-opt${active ? ' chat-poll-opt--me' : ''}`}
                        onClick={() => vote(poll.id, idx)}
                      >
                        <span className="chat-poll-bar" style={{ width: `${pct}%` }} />
                        <span className="chat-poll-label">{opt.text}</span>
                        <span className="chat-poll-pct">{pct}%</span>
                      </button>
                    )
                  })}
                </div>
                {canClose && (
                  <button type="button" className="chat-text-btn" onClick={() => closePoll(poll.id)}>
                    Close poll
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
