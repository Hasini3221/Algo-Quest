import React from 'react';
import {
  ArrowRight,
  Braces,
  Coins,
  Cpu,
  Flag,
  Gem,
  Puzzle,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { AlgoZenithLogo } from '../components/AlgoZenithLogo';
import { BoardView } from '../components/BoardView';
import type { TeamRecord } from '../types/game';

interface LandingPageProps {
  onNavigate: (path: string) => void;
  isOrganiserSignedIn?: boolean;
}

const PREVIEW_TOKENS: TeamRecord[] = [
  {
    id: 'preview-1',
    game_id: 'preview',
    team_name: 'T1',
    coins: 0,
    position: 0,
    status: 'approved',
    created_at: '',
    token_color: '#0D9488',
  },
  {
    id: 'preview-2',
    game_id: 'preview',
    team_name: 'T2',
    coins: 0,
    position: 6,
    status: 'approved',
    created_at: '',
    token_color: '#1D4ED8',
  },
  {
    id: 'preview-3',
    game_id: 'preview',
    team_name: 'T3',
    coins: 0,
    position: 12,
    status: 'approved',
    created_at: '',
    token_color: '#D97706',
  },
];

const TILE_GUIDE = [
  { icon: Flag, name: 'Start', detail: 'Beginning of the loop. Passing or landing awards bonus coins.' },
  { icon: Braces, name: 'Java', detail: 'Answer a timed Java MCQ to earn or lose virtual coins.' },
  { icon: Terminal, name: 'Python', detail: 'Test Python syntax, data structures, and output prediction.' },
  { icon: Cpu, name: 'C', detail: 'Tackle pointers, memory behavior, and core C fundamentals.' },
  { icon: Puzzle, name: 'Logic Puzzle', detail: 'Solve algorithmic thinking and logical reasoning questions.' },
  { icon: Gem, name: 'Treasure Chest', detail: 'Collect a configurable coin reward validated by the server.' },
  { icon: Sparkles, name: 'Lucky Wheel', detail: 'Spin a server-drawn outcome that can boost or trim coins.' },
  { icon: Coins, name: 'Bonus Coins', detail: 'Instant configured virtual coin boost added to team balance.' },
];

export function LandingPage({ onNavigate, isOrganiserSignedIn = false }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            ALGO QUEST
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#how-it-works"
              className="hover:text-teal-700 transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#board-tiles"
              className="hover:text-teal-700 transition-colors whitespace-nowrap shrink-0"
            >
              Board Tiles
            </a>
            <a
              href="#rules"
              className="hover:text-teal-700 transition-colors whitespace-nowrap shrink-0"
            >
              Scoring Rules
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onNavigate(isOrganiserSignedIn ? '/organiser' : '/login')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-600 rounded-lg hover:bg-teal-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isOrganiserSignedIn ? 'Open Dashboard' : 'Organiser Login'}
          </button>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative border-b border-slate-100 bg-gradient-to-b from-white via-white to-teal-50/40">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              <div className="lg:col-span-6 space-y-6 animate-aq-fade-up">
                <div className="inline-block bg-white">
                  <AlgoZenithLogo height={88} />
                </div>

                <div className="space-y-3">
                  <p className="text-sm font-semibold text-teal-700 tracking-wide">
                    Organised by AlgoZenith
                  </p>
                  <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight text-slate-900 leading-[1.06] text-balance">
                    ALGO QUEST
                  </h1>
                  <p className="font-display text-xl sm:text-2xl font-medium text-teal-700">
                    Think. Code. Compete.
                  </p>
                </div>

                <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                  A live multiplayer coding board game inspired by Ludo and Monopoly. Teams join
                  by scanning the event QR code, roll dice across programming and bonus tiles,
                  answer timed challenges in Java, Python, C, and Logic, and compete on a real-time
                  leaderboard.
                </p>

                <div className="pt-2 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onNavigate(isOrganiserSignedIn ? '/organiser' : '/login')}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 shadow-sm transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {isOrganiserSignedIn ? 'Go to Organiser Dashboard' : 'Organiser Login'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-xs text-slate-500 pt-1">
                  Competing as a team? Scan the game-specific QR code displayed by AlgoZenith at
                  the venue to register your team name.
                </p>
              </div>

              <div className="lg:col-span-6">
                <div className="aq-card p-3 sm:p-4 bg-white">
                  <BoardView
                    teams={PREVIEW_TOKENS}
                    gameState={{
                      game_id: 'preview',
                      active_team_id: 'preview-1',
                      current_question_id: null,
                      dice_value: 5,
                      turn_number: 1,
                      question_started_at: null,
                      updated_at: '',
                    }}
                    gameStatus="preview"
                    previewMode
                  />
                  <div className="flex items-center justify-between pt-3 px-1 text-xs text-slate-500">
                    <span>Interactive board layout illustration</span>
                    <span className="font-mono tabular-nums">24 tiles · 8 types</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
          <div className="max-w-2xl mb-10">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              How the live event runs
            </h2>
            <p className="text-sm sm:text-base text-slate-600 mt-2">
              Every turn, dice roll, timer tick, and coin balance is validated on the server and
              synchronised live across every screen in the hall.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                step: '01',
                title: 'Configure the game',
                body: 'AlgoZenith selects saved MCQs across four categories, sets the timer and question limit, and customises special tile rewards.',
              },
              {
                step: '02',
                title: 'Scan QR and join',
                body: 'Teams scan the unique room QR code, enter only their team name, and wait in queue for organiser approval.',
              },
              {
                step: '03',
                title: 'Roll and answer',
                body: 'The active team rolls a server-verified die, moves along the 24-tile loop, and answers before the synchronised countdown expires.',
              },
              {
                step: '04',
                title: 'Crown the winners',
                body: 'Live rankings update after every turn. When the limit is reached or the event concludes, final results are stored permanently.',
              },
            ].map((item) => (
              <div key={item.step} className="border-t border-slate-200 pt-5 space-y-2">
                <div className="font-mono text-xs font-semibold text-teal-700 tabular-nums">
                  {item.step}.
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-900">{item.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Board Tiles */}
        <section
          id="board-tiles"
          className="bg-teal-50/40 border-y border-slate-100 py-16 sm:py-20"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl mb-10">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Board tiles across the loop
              </h2>
              <p className="text-sm sm:text-base text-slate-600 mt-2">
                Four programming question categories balanced with Start, Treasure Chest, Lucky
                Wheel, and Bonus Coins tiles.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {TILE_GUIDE.map((tile) => {
                const Icon = tile.icon;
                return (
                  <div key={tile.name} className="aq-card p-5 space-y-2.5">
                    <Icon className="w-5 h-5 text-teal-700" />
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      {tile.name}
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">{tile.detail}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Scoring & Rules */}
        <section id="rules" className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-3">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Fair scoring and server rules
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Designed for high-stakes college technical events. Answers are never revealed early
                and late submissions are rejected automatically.
              </p>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="aq-card p-5">
                <div className="font-mono text-3xl font-semibold text-teal-700 tabular-nums">
                  +100
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-1">Correct answer</div>
                <p className="text-xs text-slate-600 mt-1">
                  Submitted before the server timer ends and verified on the backend.
                </p>
              </div>
              <div className="aq-card p-5">
                <div className="font-mono text-3xl font-semibold text-rose-700 tabular-nums">
                  -100
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-1">Wrong answer</div>
                <p className="text-xs text-slate-600 mt-1">
                  One locked submission per team per question with immediate feedback.
                </p>
              </div>
              <div className="aq-card p-5">
                <div className="font-mono text-3xl font-semibold text-slate-700 tabular-nums">
                  0
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-1">Timeout / skip</div>
                <p className="text-xs text-slate-600 mt-1">
                  No penalty when the countdown expires. Turn advances automatically.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <AlgoZenithLogo height={44} />
            <div className="text-left">
              <div className="font-display text-sm font-bold text-slate-900">ALGO QUEST</div>
              <div className="text-xs text-slate-500">Think. Code. Compete.</div>
            </div>
          </div>

          <div className="flex items-center gap-5 text-xs text-slate-500">
            <span>Organised by AlgoZenith</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onNavigate(isOrganiserSignedIn ? '/organiser' : '/login')}
              className="text-teal-700 hover:underline font-medium cursor-pointer"
            >
              Organiser Login
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
