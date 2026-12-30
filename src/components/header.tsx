"use client";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  ChartNoAxesColumn,
  Flame,
  Moon,
  Sun,
  Zap,
} from "lucide-react";
import { useState } from "react";

export function Header({ score }: { score?: { xp: number; streak: number } }) {
  const [dark, setDark] = useState(false);
  return (
    <header className="sitebar">
      <div className="inner flex items-center justify-between gap-2">
        <Link
          href="/"
          className="brand inline-flex items-center"
          aria-label="SmartSwipe home"
        >
          <svg
            aria-hidden="true"
            width="39"
            height="36"
            viewBox="0 0 39 36"
            fill="currentColor"
          >
            <path
              d="M1 24 11 5c.5-1 1.3-1.5 2.4-1.5H21L9.2 26H2.3A1.4 1.4 0 0 1 1 24Z"
              opacity=".55"
            />
            <path d="M10.8 30 24.2 4.6c.5-1 1.3-1.6 2.4-1.6h8.2a1.5 1.5 0 0 1 1.3 2.2L22.6 30.5a3 3 0 0 1-2.6 1.6h-8a1.45 1.45 0 0 1-1.2-2.1Z" />
          </svg>
          SmartSwipe
        </Link>
        <div className="flex items-center actions">
          {score ? (
            <>
              <div className="stats flex items-center" aria-live="polite">
                <span title="Current streak">
                  <Flame size={21} fill="#ff9237" color="#ff7724" />
                  {score.streak}
                  <span className="desktop-label"> streak</span>
                </span>
                <span>
                  <Zap size={20} color="#eea117" fill="#ffc339" />
                  {score.xp} XP
                </span>
              </div>
              <Link className="evals-link" href="/evals">
                <ChartNoAxesColumn strokeWidth={2.6} size={17} />
                Evals
                <ArrowUpRight size={15} />
              </Link>
            </>
          ) : (
            <Link className="evals-link" href="/">
              <ArrowLeft size={16} /> Play feed
            </Link>
          )}
          <button
            className="theme circle"
            aria-label={dark ? "Use light theme" : "Use dark theme"}
            onClick={() => {
              document.documentElement.classList.toggle("dark", !dark);
              setDark(!dark);
            }}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </div>
    </header>
  );
}
