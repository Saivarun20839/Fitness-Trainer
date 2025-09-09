'use client';
import { useEffect } from 'react';

export default function Home() {
  useEffect(() => {
    console.log("CLERK PUBLISHABLE KEY:", process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
    console.log("CLERK FRONTEND API:", process.env.NEXT_PUBLIC_CLERK_FRONTEND_API);
  }, []);

  return <div>Home Page</div>;
}
