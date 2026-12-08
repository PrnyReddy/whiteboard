'use client';

import Canvas from '@/components/Canvas/Canvas';
import Toolbar from '@/components/Tools/Toolbar';
import RoomPanel, { newRoomCode } from '@/components/UI/RoomPanel';
import { useEffect, useState, Suspense } from 'react';
import { useSocket } from '@/hooks/useSocket';
import { useSearchParams, useRouter } from 'next/navigation';

function WhiteboardApp() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { joinRoom } = useSocket();
  const [roomId, setRoomId] = useState<string | null>(null);

  useEffect(() => {
    const room = searchParams.get('room');
    if (!room) {
      router.replace(`/?room=${newRoomCode()}`);
    } else {
      joinRoom(room);
      setRoomId(room);
    }
  }, [searchParams, router, joinRoom]);

  if (!roomId) return null;

  return (
    <main>
      <Canvas />
      <RoomPanel roomId={roomId} />
      <Toolbar />
    </main>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm text-neutral-500">Opening room</div>}>
      <WhiteboardApp />
    </Suspense>
  );
}

