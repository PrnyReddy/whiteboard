'use client';

import React from 'react';
import { UserData } from '@/types';
import { textOn } from '@/lib/color';
import styles from './UserCursor.module.css';

interface UserCursorProps {
  user: UserData;
}

/** Pointer + name tag in the user's color. Positioned by the parent via transform. */
export const UserCursor: React.FC<UserCursorProps> = ({ user }) => (
  <div className={styles.cursor}>
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M1.5 1.5 14 6.6 8.2 8.2 6.6 14z"
        fill={user.color}
        stroke="#ffffff"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
    <span className={styles.name} style={{ backgroundColor: user.color, color: textOn(user.color) }}>
      {user.name}
    </span>
  </div>
);
