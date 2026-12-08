'use client';

import React from 'react';
import styles from './UsersList.module.css';
import { UserData } from '@/types';
import { textOn } from '@/lib/color';
import { PenIcon } from './Icons';

interface UsersListProps {
  users: UserData[];
  currentUserId: string;
  onRename: (name: string) => void;
}

const MAX_NAME_LENGTH = 32;
const INACTIVE_THRESHOLD = 30 * 1000;

const UsersList: React.FC<UsersListProps> = ({ users, currentUserId, onRename }) => {
  const [now, setNow] = React.useState(Date.now());
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState('');

  React.useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(interval);
  }, []);

  // You first, then everyone else by most recent activity.
  const sortedUsers = React.useMemo(() => [...users].sort((a, b) => {
    if (a.id === currentUserId) return -1;
    if (b.id === currentUserId) return 1;
    return (b.lastActive ?? 0) - (a.lastActive ?? 0);
  }), [users, currentUserId]);

  const startEditing = (name: string) => {
    setDraft(name);
    setEditing(true);
  };

  const commitName = () => {
    const name = draft.replace(/\s+/g, ' ').trim();
    if (name) onRename(name);
    setEditing(false);
  };

  return (
    <section className={styles.panel} aria-label="People in this room">
      <h2 className={styles.title}>
        People <span className={styles.count}>{users.length}</span>
      </h2>
      <ul className={styles.list}>
        {sortedUsers.map((user) => {
          const isSelf = user.id === currentUserId;
          const idle = !isSelf && !user.isDrawing && now - (user.lastActive ?? 0) > INACTIVE_THRESHOLD;
          return (
            <li key={user.id} className={`${styles.row} ${idle ? styles.idle : ''}`}>
              <span
                className={styles.avatar}
                style={{ backgroundColor: user.color, color: textOn(user.color) }}
                aria-hidden="true"
              >
                {user.name.charAt(0).toUpperCase()}
              </span>
              {isSelf && editing ? (
                <input
                  className={styles.nameInput}
                  value={draft}
                  maxLength={MAX_NAME_LENGTH}
                  autoFocus
                  onFocus={e => e.target.select()}
                  aria-label="Your name"
                  onChange={e => setDraft(e.target.value)}
                  onBlur={commitName}
                  onKeyDown={e => {
                    if (e.key === 'Enter') commitName();
                    if (e.key === 'Escape') setEditing(false);
                  }}
                />
              ) : isSelf ? (
                <button
                  type="button"
                  className={`${styles.name} ${styles.selfName}`}
                  title="Rename"
                  onClick={() => startEditing(user.name)}
                >
                  {user.name}
                </button>
              ) : (
                <span className={styles.name}>{user.name}</span>
              )}
              {user.isDrawing && (
                <PenIcon size={16} className={styles.meta} aria-label="Drawing" />
              )}
              {isSelf && !editing && <span className={styles.meta}>you</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default UsersList;
