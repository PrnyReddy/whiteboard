'use client';

import React from 'react';
import styles from './UsersList.module.css';
import { UserData } from '@/types';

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

  const startEditing = (name: string) => {
    setDraft(name);
    setEditing(true);
  };

  const commitName = () => {
    const name = draft.replace(/\s+/g, ' ').trim();
    if (name) onRename(name);
    setEditing(false);
  };

  React.useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  const sortedUsers = React.useMemo(() => {
    return [...users].sort((a, b) => {
      if (a.lastActive && b.lastActive) {
        return b.lastActive - a.lastActive;
      }
      return 0;
    });
  }, [users]);

  return (
    <div className={styles.usersList}>
      <h3 className={styles.title}>Connected Users ({users.length})</h3>
      <div className={styles.users}>
        {sortedUsers.map((user) => (
          <div 
            key={user.id} 
            className={`${styles.user} ${now - (user.lastActive || 0) > INACTIVE_THRESHOLD ? styles.inactive : ''}`}
          >
            <div 
              className={styles.userColor}
              style={{ backgroundColor: user.color }}
            />
            {user.id === currentUserId && editing ? (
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
            ) : user.id === currentUserId ? (
              <button
                type="button"
                className={`${styles.userName} ${styles.selfName}`}
                title="Click to rename"
                onClick={() => startEditing(user.name)}
              >
                {user.name} (you)
              </button>
            ) : (
              <span className={styles.userName}>{user.name}</span>
            )}
            {user.isDrawing && (
              <span className={styles.drawingIndicator}>
                ✏️
              </span>
            )}
            <span 
              className={`${styles.status} ${user.isDrawing ? styles.active : ''}`}
              title={user.isDrawing 
                ? 'Currently drawing' 
                : `Last active: ${new Date(user.lastActive || Date.now()).toLocaleTimeString()} (${Math.floor((now - (user.lastActive || 0)) / 1000)}s ago)`}
            />
          </div>
        ))}
      </div>
    </div>
  );
};

export default UsersList;
