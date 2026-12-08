'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import styles from './RoomPanel.module.css';
import { useClickOutside } from '@/hooks/useClickOutside';
import { CheckIcon, ChevronDownIcon, LinkIcon, PlusIcon } from './Icons';

// Same shape the server accepts in join-room.
const toRoomCode = (v: string) => v.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32);
export const newRoomCode = () => Math.random().toString(36).substring(2, 8);

const RoomPanel = ({ roomId }: { roomId: string }) => {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [code, setCode] = React.useState('');
  const [copied, setCopied] = React.useState(false);
  const panelRef = useClickOutside(() => setOpen(false));

  const goTo = (room: string) => {
    setOpen(false);
    setCode('');
    if (room !== roomId) router.push(`/?room=${room}`);
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={styles.panel} ref={panelRef}>
      <span className={styles.wordmark}>Whiteboard</span>
      <span className={styles.separator} aria-hidden="true" />
      <button
        type="button"
        className={styles.roomButton}
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Switch room"
      >
        <span className={styles.roomCode}>{roomId}</span>
        <ChevronDownIcon size={16} />
      </button>
      <button type="button" className={styles.copyButton} onClick={copyLink}>
        {copied ? <CheckIcon size={16} /> : <LinkIcon size={16} />}
        {copied ? 'Copied' : 'Copy link'}
      </button>

      {open && (
        <div className={styles.popover} role="dialog" aria-label="Switch room">
          <form
            className={styles.joinRow}
            onSubmit={(e) => {
              e.preventDefault();
              if (code) goTo(code);
            }}
          >
            <input
              className={styles.input}
              value={code}
              onChange={(e) => setCode(toRoomCode(e.target.value))}
              placeholder="Room code"
              aria-label="Room code"
              autoFocus
            />
            <button type="submit" className={styles.joinButton} disabled={!code}>
              Join
            </button>
          </form>
          <button type="button" className={styles.newRoom} onClick={() => goTo(newRoomCode())}>
            <PlusIcon size={16} />
            New room
          </button>
        </div>
      )}
    </div>
  );
};

export default RoomPanel;
