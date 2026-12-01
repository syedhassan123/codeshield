"use client";

import { useEffect, useState } from "react";
import { greetingForHour } from "@/lib/interviewer/greeting";

export function InterviewerGreeting({ name }: { name: string }) {
  const [greeting, setGreeting] = useState<string | null>(null);

  useEffect(() => {
    setGreeting(greetingForHour(new Date().getHours()));
  }, []);

  return <>{greeting ? `${greeting}, ${name} 👋` : `${name} 👋`}</>;
}
