/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback, Component } from 'react';
import { Sword, Zap, Shield, Heart, Trophy, Play, RotateCcw, Flame, Target, Star, ChevronUp, Hand, Keyboard, ShieldAlert, Cpu, Bomb, ZapOff, Activity, Snowflake, Ghost, Zap as ZapIcon, CircleDot, Timer, Syringe, Radiation, X, Plus, MessageSquare, Send, LogOut, User as UserIcon, ShieldCheck, Users, BarChart2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Hands, Results, HAND_CONNECTIONS } from '@mediapipe/hands';
import { Camera } from '@mediapipe/camera_utils';
import { io, Socket } from 'socket.io-client';

// --- Firebase Imports ---
import { auth, db } from './firebase';
import { supabase, isSupabaseConfigured } from './lib/supabase';
import { isRedisConfigured } from './lib/redis';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged,
  User,
  GoogleAuthProvider,
  signInWithPopup
} from 'firebase/auth';
import { 
  collection, 
  addDoc, 
  query, 
  orderBy, 
  limit, 
  onSnapshot, 
  serverTimestamp,
  doc,
  getDoc,
  setDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  arrayUnion,
  arrayRemove,
  deleteField
} from 'firebase/firestore';
import { useAuthState } from 'react-firebase-hooks/auth';

// --- Constants & Types ---

enum GameState {
  HOME,
  EQUIPMENT,
  MENU,
  PLAYING,
  UPGRADE,
  GAME_OVER,
  BOSS_INTRO,
  CLEAR,
  VICTORY,
  MATCHMAKING,
  PVP_PLAYING,
  PVP_GAME_OVER,
  PVP_VICTORY
}

enum EquipmentType {
  WEAPON,
  ARMOR,
  ACCESSORY
}

enum Rarity {
  COMMON,
  UNCOMMON,
  RARE,
  EPIC,
  LEGENDARY,
  MYTHIC,
  GENESIS,
  ULTIMATE,
  ULTIMATE_RARE
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

let globalSetSystemMessage: ((msg: string | null) => void) | null = null;

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  
  // Check for Quota Exceeded error
  if (errorMessage.includes('Quota exceeded')) {
    globalSetSystemMessage?.('Firestore daily quota exceeded. Please try again tomorrow.');
    setTimeout(() => globalSetSystemMessage?.(null), 5000);
  }

  const errInfo: FirestoreErrorInfo = {
    error: errorMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  const errorString = JSON.stringify(errInfo);
  console.error('Firestore Error: ', errorString);
  if (errInfo.error.includes('Missing or insufficient permissions') || errInfo.error.includes('permission-denied')) {
    throw new Error(errorString);
  }
  return new Error(errorString);
}

interface Equipment {
  id: string; // Unique instance ID
  baseId: string; // Template ID
  name: string;
  type: EquipmentType;
  rarity: Rarity;
  enhanceLevel: number;
  stats: {
    damage?: number;
    hp?: number;
    speed?: number;
    critChance?: number;
    fireRate?: number;
  };
  description: string;
}

const getRarityColor = (rarity: Rarity) => {
  switch (rarity) {
    case Rarity.COMMON: return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
    case Rarity.UNCOMMON: return 'bg-green-500/20 text-green-400 border-green-500/30';
    case Rarity.RARE: return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
    case Rarity.EPIC: return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
    case Rarity.LEGENDARY: return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
    case Rarity.MYTHIC: return 'bg-red-500/20 text-red-500 border-red-500/30 shadow-[0_0_10px_rgba(239,68,68,0.3)]';
    case Rarity.GENESIS: return 'bg-white/20 text-white border-white/50 shadow-[0_0_20px_rgba(255,255,255,0.5)] animate-pulse';
    case Rarity.ULTIMATE: return 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50 shadow-[0_0_30px_rgba(6,182,212,0.6)] animate-pulse';
    case Rarity.ULTIMATE_RARE: return 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/50 shadow-[0_0_40px_rgba(217,70,239,0.8)] animate-pulse';
    default: return 'bg-gray-500/20 text-gray-400 border-gray-500/30';
  }
};

const ALL_EQUIPMENT_TEMPLATES = [
  // Weapons
  { baseId: 'w1', name: 'Basic Laser', type: EquipmentType.WEAPON, rarity: Rarity.COMMON, stats: { damage: 1, fireRate: 500 }, description: 'A standard-issue laser weapon.' },
  { baseId: 'w2', name: 'Plasma Cannon', type: EquipmentType.WEAPON, rarity: Rarity.RARE, stats: { damage: 3, fireRate: 800 }, description: 'Fires a powerful single shot.' },
  { baseId: 'w3', name: 'Rapid Vulcan', type: EquipmentType.WEAPON, rarity: Rarity.UNCOMMON, stats: { damage: 0.5, fireRate: 200 }, description: 'Boasts an extremely high fire rate.' },
  { baseId: 'w4', name: 'Rail Gun', type: EquipmentType.WEAPON, rarity: Rarity.EPIC, stats: { damage: 10, fireRate: 1500 }, description: 'Fires a hyper-velocity round that pierces everything.' },
  { baseId: 'w5', name: 'Gravity Collapser', type: EquipmentType.WEAPON, rarity: Rarity.LEGENDARY, stats: { damage: 5, fireRate: 1000, critChance: 0.2 }, description: 'Warps space to inflict massive damage.' },
  { baseId: 'w6', name: 'Mini Missile Pod', type: EquipmentType.WEAPON, rarity: Rarity.RARE, stats: { damage: 2, fireRate: 600 }, description: 'Fires multiple guided missiles.' },
  { baseId: 'w7', name: 'Beam Rifle', type: EquipmentType.WEAPON, rarity: Rarity.UNCOMMON, stats: { damage: 1.5, fireRate: 400 }, description: 'A beam weapon with stable output.' },
  { baseId: 'w8', name: 'Chain Lightning Cannon', type: EquipmentType.WEAPON, rarity: Rarity.RARE, stats: { damage: 1.2, fireRate: 450 }, description: 'Fires an arc that chains between enemies.' },
  { baseId: 'w9', name: 'Cryo Beam', type: EquipmentType.WEAPON, rarity: Rarity.UNCOMMON, stats: { damage: 0.8, fireRate: 300 }, description: 'Fires a freezing ray that slows enemies.' },
  { baseId: 'w10', name: 'Acid Sprayer', type: EquipmentType.WEAPON, rarity: Rarity.RARE, stats: { damage: 2.5, fireRate: 700 }, description: 'Sprays acid that deals damage over time.' },
  { baseId: 'w11', name: 'Sonic Shockwave', type: EquipmentType.WEAPON, rarity: Rarity.EPIC, stats: { damage: 4, fireRate: 900 }, description: 'Delivers a wide-area sonic blast.' },
  { baseId: 'w12', name: 'Black Hole Generator', type: EquipmentType.WEAPON, rarity: Rarity.LEGENDARY, stats: { damage: 8, fireRate: 2000 }, description: 'Creates a black hole that pulls in and destroys enemies.' },
  
  // Armor
  { baseId: 'a1', name: 'Reinforced Suit', type: EquipmentType.ARMOR, rarity: Rarity.COMMON, stats: { hp: 20 }, description: 'Provides basic defense.' },
  { baseId: 'a2', name: 'Nano Armor', type: EquipmentType.ARMOR, rarity: Rarity.EPIC, stats: { hp: 100, speed: 1 }, description: 'Armor packed with cutting-edge nano technology.' },
  { baseId: 'a3', name: 'Titanium Plate', type: EquipmentType.ARMOR, rarity: Rarity.UNCOMMON, stats: { hp: 40 }, description: 'Crafted from solid titanium alloy.' },
  { baseId: 'a4', name: 'Light Alloy Suit', type: EquipmentType.ARMOR, rarity: Rarity.RARE, stats: { hp: 30, speed: 1.5 }, description: 'A suit focused on mobility over defense.' },
  { baseId: 'a5', name: 'Force Field Generator', type: EquipmentType.ARMOR, rarity: Rarity.LEGENDARY, stats: { hp: 150, speed: 0.5 }, description: 'Generates a powerful force field to protect the core.' },
  { baseId: 'a6', name: 'Reflective Coat Armor', type: EquipmentType.ARMOR, rarity: Rarity.RARE, stats: { hp: 50 }, description: 'Has a chance to deflect enemy bullets.' },
  { baseId: 'a7', name: 'Bio Suit', type: EquipmentType.ARMOR, rarity: Rarity.UNCOMMON, stats: { hp: 35 }, description: 'A bio suit equipped with self-regeneration.' },
  { baseId: 'a8', name: 'Heavy Battle Suit', type: EquipmentType.ARMOR, rarity: Rarity.EPIC, stats: { hp: 120, speed: -0.5 }, description: 'Sacrifices mobility for maximum defense.' },
  
  // Accessories
  { baseId: 'acc1', name: 'Energy Core', type: EquipmentType.ACCESSORY, rarity: Rarity.RARE, stats: { damage: 2, critChance: 0.1 }, description: 'A core that amplifies attack power.' },
  { baseId: 'acc2', name: 'Targeting Module', type: EquipmentType.ACCESSORY, rarity: Rarity.UNCOMMON, stats: { critChance: 0.15 }, description: 'An auxiliary device for precision shooting.' },
  { baseId: 'acc3', name: 'Cooling Module', type: EquipmentType.ACCESSORY, rarity: Rarity.RARE, stats: { fireRate: -100 }, description: 'Prevents weapon overheating to increase fire rate.' },
  { baseId: 'acc4', name: 'Booster Engine', type: EquipmentType.ACCESSORY, rarity: Rarity.EPIC, stats: { speed: 2 }, description: 'Dramatically increases movement speed.' },
  { baseId: 'acc5', name: 'Overclock Chip', type: EquipmentType.ACCESSORY, rarity: Rarity.LEGENDARY, stats: { damage: 5, fireRate: -200 }, description: 'Pushes the system past its limits to enhance all stats.' },
  { baseId: 'acc6', name: 'Lucky Coin', type: EquipmentType.ACCESSORY, rarity: Rarity.UNCOMMON, stats: { critChance: 0.2 }, description: 'Greatly increases critical hit chance.' },
  { baseId: 'acc7', name: 'Emergency Battery', type: EquipmentType.ACCESSORY, rarity: Rarity.RARE, stats: { hp: 25 }, description: 'Supplies extra energy in emergencies.' },
  { baseId: 'acc8', name: 'Dimension Jumper', type: EquipmentType.ACCESSORY, rarity: Rarity.EPIC, stats: { speed: 1.2, critChance: 0.1 }, description: 'Provides dimensional mobility to traverse space.' },
  
  // More Weapons
  { baseId: 'w13', name: 'Solar Ray Cannon', type: EquipmentType.WEAPON, rarity: Rarity.EPIC, stats: { damage: 6, fireRate: 1200 }, description: 'Concentrates solar energy and fires it.' },
  { baseId: 'w14', name: 'Neutron Rifle', type: EquipmentType.WEAPON, rarity: Rarity.RARE, stats: { damage: 3.5, fireRate: 550 }, description: 'Fires neutron rounds that disintegrate matter.' },
  { baseId: 'w15', name: 'Plasma Cutter', type: EquipmentType.WEAPON, rarity: Rarity.UNCOMMON, stats: { damage: 2, fireRate: 350 }, description: 'Delivers powerful cutting force at close range.' },
  { baseId: 'w16', name: 'Space Compressor', type: EquipmentType.WEAPON, rarity: Rarity.LEGENDARY, stats: { damage: 12, fireRate: 2500 }, description: 'Compresses space at the target point to destroy it.' },
  { baseId: 'w17', name: 'Lightning Chain', type: EquipmentType.WEAPON, rarity: Rarity.RARE, stats: { damage: 1.8, fireRate: 400 }, description: 'A lightning weapon that strikes multiple enemies simultaneously.' },
  { baseId: 'w18', name: 'Toxic Gas Sprayer', type: EquipmentType.WEAPON, rarity: Rarity.UNCOMMON, stats: { damage: 1.2, fireRate: 250 }, description: 'Disperses toxic gas over a wide area.' },
  
  // More Armor
  { baseId: 'a9', name: 'Gravity Control Suit', type: EquipmentType.ARMOR, rarity: Rarity.EPIC, stats: { hp: 80, speed: 2 }, description: 'Manipulates gravity to maximize mobility.' },
  { baseId: 'a10', name: 'Energy Absorb Armor', type: EquipmentType.ARMOR, rarity: Rarity.RARE, stats: { hp: 60 }, description: 'Converts a portion of damage received into energy.' },
  { baseId: 'a11', name: 'Stealth Coat Suit', type: EquipmentType.ARMOR, rarity: Rarity.UNCOMMON, stats: { hp: 25, speed: 1.2 }, description: 'Coated to evade enemy detection.' },
  { baseId: 'a12', name: 'Phoenix Feather', type: EquipmentType.ARMOR, rarity: Rarity.LEGENDARY, stats: { hp: 200 }, description: 'Legendary armor that grants tremendous vitality.' },
  
  // More Accessories
  { baseId: 'acc9', name: 'Tactical Goggles', type: EquipmentType.ACCESSORY, rarity: Rarity.UNCOMMON, stats: { critChance: 0.12 }, description: 'Helps identify enemy weak points.' },
  { baseId: 'acc10', name: 'Overload Battery', type: EquipmentType.ACCESSORY, rarity: Rarity.RARE, stats: { damage: 4, fireRate: 100 }, description: 'Boosts power but slightly reduces fire rate.' },
  { baseId: 'acc11', name: 'Nano Repair Bot', type: EquipmentType.ACCESSORY, rarity: Rarity.EPIC, stats: { hp: 50 }, description: 'Nano robots that continuously repair the ship.' },
  { baseId: 'acc12', name: 'Hourglass of Time', type: EquipmentType.ACCESSORY, rarity: Rarity.LEGENDARY, stats: { fireRate: -300, speed: 0.5 }, description: 'Manipulates the flow of time to increase attack speed.' },
];

enum StageType {
  FOREST,
  CITY,
  DEEP_CITY,
  STORY_2_1
}

enum EnemyType {
  BASIC,
  FAST,
  TANK,
  SHOOTER,
  EXPLOSIVE,
  SHIELDED,
  SWARM,
  DRONE,
  ROBOT
}

interface Upgrade {
  id: string;
  name: string;
  description: string;
  icon: React.ReactNode;
  level: number;
  maxLevel: number;
}

interface GameCamera {
  x: number;
  y: number;
}

// --- Game Classes ---

class Particle {
  x: number; y: number; vx: number; vy: number; life: number; color: string; size: number;
  constructor(x: number, y: number, color: string, size = 2) {
    this.x = x; this.y = y;
    this.vx = (Math.random() - 0.5) * 8;
    this.vy = (Math.random() - 0.5) * 8;
    this.life = 1.0; this.color = color; this.size = size;
  }
  update() { this.x += this.vx; this.y += this.vy; this.life -= 0.02; }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.globalAlpha = this.life; 
    ctx.fillStyle = this.color;
    ctx.fillRect(this.x - this.size/2, this.y - this.size/2, this.size, this.size);
    ctx.globalAlpha = 1.0;
  }
}

class Bullet {
  x: number; y: number; vx: number; vy: number; damage: number; color: string; isEnemy: boolean; pierceCount: number;
  constructor(x: number, y: number, angle: number, speed: number, damage: number, isEnemy = false, pierceCount = 0) {
    this.x = x; this.y = y;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.damage = damage;
    this.color = isEnemy ? '#ff0000' : '#00ffff';
    this.isEnemy = isEnemy;
    this.pierceCount = pierceCount;
  }
  update() { this.x += this.vx; this.y += this.vy; }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = this.color;
    ctx.beginPath(); ctx.arc(this.x, this.y, this.isEnemy ? 6 : 4, 0, Math.PI * 2); ctx.fill();
  }
}

class Enemy {
  x: number; y: number; hp: number; maxHp: number; speed: number; radius: number; color: string; type: EnemyType; lastShot: number = 0;
  isShielded: boolean = false;
  shieldAngle: number = 0;
  skills: string[] = [];
  lastSkillTime: number = 0;
  
  constructor(x: number, y: number, level: number, currentStage: StageType, type: EnemyType = EnemyType.BASIC) {
    this.x = x; this.y = y;
    this.type = type;
    
    const isStory2 = currentStage === StageType.STORY_2_1;
    const baseStage = isStory2 ? StageType.DEEP_CITY : currentStage;

    switch(type) {
      case EnemyType.FAST:
        this.hp = (baseStage === StageType.DEEP_CITY ? 20 : baseStage === StageType.CITY ? 2 : 1) + Math.floor(level / 4);
        this.speed = baseStage === StageType.DEEP_CITY ? 12.0 : baseStage === StageType.CITY ? 4.5 : 3.5;
        this.radius = 10;
        this.color = '#ffff00';
        break;
      case EnemyType.TANK:
        this.hp = (baseStage === StageType.DEEP_CITY ? 100 : baseStage === StageType.CITY ? 15 : 8) + level * 5;
        this.speed = baseStage === StageType.DEEP_CITY ? 3.0 : baseStage === StageType.CITY ? 1.2 : 1.0;
        this.radius = 25;
        this.color = '#aa00ff';
        break;
      case EnemyType.SHOOTER:
        this.hp = (baseStage === StageType.DEEP_CITY ? 40 : baseStage === StageType.CITY ? 5 : 2.5) + level * 2.0;
        this.speed = baseStage === StageType.DEEP_CITY ? 5.0 : baseStage === StageType.CITY ? 1.8 : 1.5;
        this.radius = 15;
        this.color = '#00ff00';
        break;
      case EnemyType.EXPLOSIVE:
        this.hp = (baseStage === StageType.DEEP_CITY ? 30 : baseStage === StageType.CITY ? 4 : 2) + level * 1.5;
        this.speed = baseStage === StageType.DEEP_CITY ? 10.0 : baseStage === StageType.CITY ? 4.2 : 3.8;
        this.radius = 12;
        this.color = '#ff4400';
        break;
      case EnemyType.SHIELDED:
        this.hp = (baseStage === StageType.DEEP_CITY ? 80 : baseStage === StageType.CITY ? 10 : 5) + level * 2.5;
        this.speed = baseStage === StageType.DEEP_CITY ? 4.0 : baseStage === StageType.CITY ? 1.5 : 1.3;
        this.radius = 20;
        this.color = '#4444ff';
        this.isShielded = true;
        break;
      case EnemyType.SWARM:
        this.hp = baseStage === StageType.DEEP_CITY ? 10.0 : baseStage === StageType.CITY ? 1.5 : 1.0;
        this.speed = baseStage === StageType.DEEP_CITY ? 8.0 : baseStage === StageType.CITY ? 3.5 : 3.0;
        this.radius = 6;
        this.color = '#ffffff';
        break;
      case EnemyType.DRONE:
        this.hp = (baseStage === StageType.DEEP_CITY ? 60 : baseStage === StageType.CITY ? 8 : 4) + level * 2.0;
        this.speed = baseStage === StageType.DEEP_CITY ? 7.0 : baseStage === StageType.CITY ? 2.8 : 2.4;
        this.radius = 14;
        this.color = '#00ffff';
        break;
      case EnemyType.ROBOT:
        this.hp = (baseStage === StageType.DEEP_CITY ? 200 : baseStage === StageType.CITY ? 25 : 15) + level * 10;
        this.speed = baseStage === StageType.DEEP_CITY ? 3.0 : baseStage === StageType.CITY ? 1.0 : 0.8;
        this.radius = 30;
        this.color = '#888888';
        break;
      default:
        this.hp = (baseStage === StageType.DEEP_CITY ? 30 : baseStage === StageType.CITY ? 3 : 1.8) + level * 2.0;
        this.speed = baseStage === StageType.DEEP_CITY ? 6.0 : baseStage === StageType.CITY ? 2.2 : 2.0;
        this.radius = 15;
        this.color = '#ff0066';
    }
    // Global difficulty increase
    this.hp *= 1.3;
    this.speed *= 1.1;

    if (isStory2) {
      this.hp *= 1.5; // Slightly higher HP for 2-1
      const numSkills = Math.floor(Math.random() * 3); // 0 to 2 skills
      const availableSkills = ['spread', 'speed', 'shield', 'haste', 'aura', 'orbit', 'heal'];
      for (let i = 0; i < numSkills; i++) {
        const skill = availableSkills[Math.floor(Math.random() * availableSkills.length)];
        if (!this.skills.includes(skill)) this.skills.push(skill);
      }
      if (this.skills.includes('shield')) this.isShielded = true;
      if (this.skills.includes('speed')) this.speed *= 1.5;
    }

    this.maxHp = this.hp;
  }
  update(px: number, py: number, time: number, bullets: Bullet[]) {
    const dist = Math.hypot(px - this.x, py - this.y);
    const angle = Math.atan2(py - this.y, px - this.x);
    this.shieldAngle = angle;

    let currentSpeed = this.speed;
    if (this.skills.includes('haste') && time % 5000 < 1000) {
      currentSpeed *= 2;
    }

    if (this.skills.includes('heal') && time - this.lastSkillTime > 1000) {
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.05);
      this.lastSkillTime = time;
    }

    if (this.type === EnemyType.SHOOTER && dist < 300) {
      if (time - this.lastShot > 2000) {
        if (this.skills.includes('spread')) {
          bullets.push(new Bullet(this.x, this.y, angle - 0.2, 5, 10, true));
          bullets.push(new Bullet(this.x, this.y, angle, 5, 10, true));
          bullets.push(new Bullet(this.x, this.y, angle + 0.2, 5, 10, true));
        } else {
          bullets.push(new Bullet(this.x, this.y, angle, 5, 10, true));
        }
        this.lastShot = time;
      }
      if (dist < 200) {
        this.x -= Math.cos(angle) * currentSpeed;
        this.y -= Math.sin(angle) * currentSpeed;
      }
    } else if (this.type === EnemyType.DRONE && dist < 400) {
      if (time - this.lastShot > 1500) {
        if (this.skills.includes('spread')) {
          bullets.push(new Bullet(this.x, this.y, angle - 0.2, 7, 12, true));
          bullets.push(new Bullet(this.x, this.y, angle, 7, 12, true));
          bullets.push(new Bullet(this.x, this.y, angle + 0.2, 7, 12, true));
        } else {
          bullets.push(new Bullet(this.x, this.y, angle, 7, 12, true));
        }
        this.lastShot = time;
      }
      // Orbit player
      const orbitAngle = angle + Math.PI / 2;
      this.x += Math.cos(orbitAngle) * currentSpeed;
      this.y += Math.sin(orbitAngle) * currentSpeed;
    } else {
      if (this.skills.includes('spread') && time - this.lastShot > 3000 && dist < 300) {
        bullets.push(new Bullet(this.x, this.y, angle - 0.2, 4, 5, true));
        bullets.push(new Bullet(this.x, this.y, angle, 4, 5, true));
        bullets.push(new Bullet(this.x, this.y, angle + 0.2, 4, 5, true));
        this.lastShot = time;
      }
      this.x += Math.cos(angle) * currentSpeed;
      this.y += Math.sin(angle) * currentSpeed;
    }
  }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = this.color;
    
    if (this.type === EnemyType.TANK || this.type === EnemyType.ROBOT) {
      ctx.fillRect(this.x - this.radius, this.y - this.radius, this.radius * 2, this.radius * 2);
    } else if (this.type === EnemyType.FAST || this.type === EnemyType.SWARM) {
      ctx.beginPath();
      ctx.moveTo(this.x, this.y - this.radius);
      ctx.lineTo(this.x + this.radius, this.y);
      ctx.lineTo(this.x, this.y + this.radius);
      ctx.lineTo(this.x - this.radius, this.y);
      ctx.closePath(); ctx.fill();
    } else if (this.type === EnemyType.SHOOTER || this.type === EnemyType.DRONE) {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const angle = (i * Math.PI * 2) / 6;
        const rx = this.x + Math.cos(angle) * this.radius;
        const ry = this.y + Math.sin(angle) * this.radius;
        if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
      }
      ctx.closePath(); ctx.fill();
    } else if (this.type === EnemyType.EXPLOSIVE) {
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
      ctx.fill();
      // Pulsing core
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.radius * 0.5 * (0.5 + Math.sin(Date.now() / 100) * 0.5), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath(); ctx.moveTo(this.x, this.y - this.radius);
      ctx.lineTo(this.x + this.radius, this.y + this.radius);
      ctx.lineTo(this.x - this.radius, this.y + this.radius);
      ctx.closePath(); ctx.fill();
    }

    if (this.isShielded) {
      ctx.strokeStyle = '#00ffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.radius + 5, this.shieldAngle - 0.8, this.shieldAngle + 0.8);
      ctx.stroke();
    }

    if (this.skills.includes('aura')) {
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.radius + 20, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 0, 0, 0.3)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (this.skills.includes('orbit')) {
      const time = Date.now();
      const angle = time / 400;
      const bx = this.x + Math.cos(angle) * (this.radius + 15);
      const by = this.y + Math.sin(angle) * (this.radius + 15);
      ctx.fillStyle = '#ff00ff';
      ctx.beginPath();
      ctx.arc(bx, by, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    
    // Health bar
    if (this.hp < this.maxHp) {
      ctx.fillStyle = '#333';
      ctx.fillRect(this.x - 15, this.y - this.radius - 10, 30, 4);
      ctx.fillStyle = '#f00';
      ctx.fillRect(this.x - 15, this.y - this.radius - 10, 30 * (this.hp / this.maxHp), 4);
    }
  }
}

class Boss {
  x: number; y: number; hp: number; maxHp: number; radius: number = 100; color: string = '#ffffff'; lastShot: number = 0; phase: number = 1;
  type: StageType;
  lastSpecial: number = 0;
  pattern: number = 0;
  patternTimer: number = 0;

  constructor(x: number, y: number, level: number, type: StageType) {
    this.x = x; this.y = y;
    this.type = type;
    if (type === StageType.STORY_2_1) {
      this.hp = (10000 + level * 2000) * 30; // 30x of DEEP_CITY
      this.color = '#ff0000';
      this.radius = 200;
    } else if (type === StageType.DEEP_CITY) {
      this.hp = 10000 + level * 2000;
      this.color = '#ffffff';
      this.radius = 150;
    } else {
      this.hp = type === StageType.CITY ? 2000 + level * 300 : 600 + level * 150;
      this.color = type === StageType.CITY ? '#ff00ff' : '#00ff00';
    }
    this.hp *= 1.3; // Global difficulty increase
    this.maxHp = this.hp;
  }

  update(px: number, py: number, time: number, bullets: Bullet[], particles: Particle[], enemies: Enemy[]) {
    const distToPlayer = Math.hypot(px - this.x, py - this.y);
    const angleToPlayer = Math.atan2(py - this.y, px - this.x);

    const isStory2 = this.type === StageType.STORY_2_1;
    const isDeepCity = this.type === StageType.DEEP_CITY || isStory2;
    const dmgMult = isStory2 ? 30 : 1;

    // Movement
    const speed = isDeepCity ? (isStory2 ? 3.5 * 30 : 3.5) : this.type === StageType.CITY ? 2.0 : 1.2;
    if (distToPlayer > 400) {
      this.x += Math.cos(angleToPlayer) * speed;
      this.y += Math.sin(angleToPlayer) * speed;
    } else if (distToPlayer < 300) {
      this.x -= Math.cos(angleToPlayer) * (speed * 0.8);
      this.y -= Math.sin(angleToPlayer) * (speed * 0.8);
    }

    if (this.hp < this.maxHp / 2) this.phase = 2;

    this.patternTimer += 16;
    const patternDuration = isDeepCity ? 2000 : this.type === StageType.CITY ? 3000 : 5000;
    if (this.patternTimer > patternDuration) {
      this.pattern = (this.pattern + 1) % (isDeepCity ? 7 : this.type === StageType.CITY ? 5 : 3);
      this.patternTimer = 0;
    }

    // Deep City Boss Patterns (Final Boss)
    if (isDeepCity) {
      if (this.pattern === 0) { // Mega Beam
        if (time - this.lastShot > 100) {
          bullets.push(new Bullet(this.x, this.y, angleToPlayer, 20, 100 * dmgMult, true));
          this.lastShot = time;
        }
      } else if (this.pattern === 1) { // Chaos Nova
        const count = 40;
        for (let i = 0; i < count; i++) {
          const a = (i * Math.PI * 2) / count + (time / 100);
          bullets.push(new Bullet(this.x, this.y, a, 8, 50 * dmgMult, true));
        }
      } else if (this.pattern === 2) { // Homing Barrage
        if (time - this.lastShot > 300) {
          for (let i = 0; i < 5; i++) {
            const a = angleToPlayer + (Math.random() - 0.5) * 2;
            bullets.push(new Bullet(this.x, this.y, a, 10, 60 * dmgMult, true));
          }
          this.lastShot = time;
        }
      } else if (this.pattern === 3) { // Teleport & Slam
        if (this.patternTimer < 50) {
          this.x = px + (Math.random() - 0.5) * 400;
          this.y = py + (Math.random() - 0.5) * 400;
          for (let i = 0; i < 20; i++) particles.push(new Particle(this.x, this.y, '#fff', 10));
        }
      } else if (this.pattern === 4) { // Spiral Death
        const count = 60;
        for (let i = 0; i < count; i++) {
          const a = (i * Math.PI * 2) / count + (time / 50);
          bullets.push(new Bullet(this.x, this.y, a, 15, 80 * dmgMult, true));
        }
      } else if (this.pattern === 5) { // Gravity Well
        enemies.forEach(e => {
          const d = Math.hypot(e.x - px, e.y - py);
          if (d < 500) {
            const a = Math.atan2(py - e.y, px - e.x);
            e.x += Math.cos(a) * 10;
            e.y += Math.sin(a) * 10;
          }
        });
      } else if (this.pattern === 6) { // Final Judgement
        if (time - this.lastShot > 500) {
          const count = 100;
          for (let i = 0; i < count; i++) {
            const a = (i * Math.PI * 2) / count;
            bullets.push(new Bullet(this.x, this.y, a, 25, 150 * dmgMult, true));
          }
          this.lastShot = time;
        }
      }
    }
    // Forest Boss Patterns (3)
    else if (this.type === StageType.FOREST) {
      if (this.pattern === 0) { // Spore Burst
        if (time - this.lastShot > (this.phase === 2 ? 400 : 800)) {
          const count = this.phase === 2 ? 24 : 16;
          for (let i = 0; i < count; i++) {
            const a = (i * Math.PI * 2) / count + (time / 500);
            bullets.push(new Bullet(this.x, this.y, a, 4, 20, true));
          }
          this.lastShot = time;
        }
      } else if (this.pattern === 1) { // Homing Spores
        if (time - this.lastShot > 1000) {
          for (let i = 0; i < (this.phase === 2 ? 5 : 3); i++) {
            const a = angleToPlayer + (Math.random() - 0.5);
            bullets.push(new Bullet(this.x, this.y, a, 6, 25, true));
          }
          this.lastShot = time;
        }
      } else if (this.pattern === 2) { // Charge
        const chargeSpeed = this.phase === 2 ? 6 : 4;
        this.x += Math.cos(angleToPlayer) * chargeSpeed;
        this.y += Math.sin(angleToPlayer) * chargeSpeed;
        if (Math.random() < 0.3) particles.push(new Particle(this.x, this.y, '#4a2c00', 10));
      }
    } 
    // City Boss Patterns (5)
    else {
      if (this.pattern === 0) { // Laser Spread
        if (time - this.lastShot > 250) {
          const count = this.phase === 2 ? 9 : 5;
          for (let i = 0; i < count; i++) {
            const a = angleToPlayer + (i - (count-1)/2) * 0.15;
            bullets.push(new Bullet(this.x, this.y, a, 12, 35, true));
          }
          this.lastShot = time;
        }
      } else if (this.pattern === 1) { // Orbital Lasers
        const count = this.phase === 2 ? 20 : 12;
        for (let i = 0; i < count; i++) {
          const a = (i * Math.PI * 2) / count + (time / 150);
          bullets.push(new Bullet(this.x, this.y, a, 6, 25, true));
        }
      } else if (this.pattern === 2) { // Rocket Barrage
        if (time - this.lastShot > 800) {
          for (let i = 0; i < 12; i++) {
            const a = Math.random() * Math.PI * 2;
            bullets.push(new Bullet(this.x, this.y, a, 4, 45, true));
          }
          this.lastShot = time;
        }
      } else if (this.pattern === 3) { // Dash & Slash
        const dashSpeed = this.phase === 2 ? 12 : 8;
        this.x += Math.cos(angleToPlayer) * dashSpeed;
        this.y += Math.sin(angleToPlayer) * dashSpeed;
        for (let i = 0; i < 8; i++) particles.push(new Particle(this.x, this.y, '#ff00ff', 6));
      } else if (this.pattern === 4) { // Screen Pulse
        if (time - this.lastShot > 1500) {
          const count = 80;
          for (let i = 0; i < count; i++) {
            const a = (i * Math.PI * 2) / count;
            bullets.push(new Bullet(this.x, this.y, a, 14, 60, true));
          }
          this.lastShot = time;
        }
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.shadowBlur = 40; ctx.shadowColor = this.color;
    ctx.fillStyle = this.color;
    
    if (this.type === StageType.FOREST) {
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI * 2) / 12;
        const r = this.radius * (0.8 + Math.sin(Date.now() / 150 + i) * 0.2);
        const rx = this.x + Math.cos(a) * r;
        const ry = this.y + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry);
      }
      ctx.closePath(); ctx.fill();
    } else {
      ctx.fillRect(this.x - this.radius, this.y - this.radius, this.radius * 2, this.radius * 2);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 6;
      ctx.strokeRect(this.x - this.radius + 15, this.y - this.radius + 15, this.radius * 2 - 30, this.radius * 2 - 30);
      // Glowing eye
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(this.x, this.y, 20 + Math.sin(Date.now()/100)*10, 0, Math.PI*2);
      ctx.fill();
    }

    // Health Bar
    const barWidth = 300;
    ctx.fillStyle = '#111';
    ctx.fillRect(this.x - barWidth/2, this.y - this.radius - 40, barWidth, 15);
    ctx.fillStyle = this.color;
    ctx.fillRect(this.x - barWidth/2, this.y - this.radius - 40, barWidth * (this.hp / this.maxHp), 15);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.strokeRect(this.x - barWidth/2, this.y - this.radius - 40, barWidth, 15);
    
    ctx.restore();
  }
}

class Gem {
  x: number; y: number; xp: number; radius: number = 6; type: 'xp' | 'item';
  constructor(x: number, y: number, xp: number, type: 'xp' | 'item' = 'xp') { 
    this.x = x; this.y = y; this.xp = xp; 
    this.type = type;
  }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    if (this.type === 'item') {
      ctx.fillStyle = '#00ffff';
      ctx.shadowBlur = 15; ctx.shadowColor = '#00ffff';
      ctx.beginPath();
      ctx.moveTo(this.x, this.y - 10);
      ctx.lineTo(this.x + 10, this.y);
      ctx.lineTo(this.x, this.y + 10);
      ctx.lineTo(this.x - 10, this.y);
      ctx.closePath(); ctx.fill();
    } else {
      ctx.fillStyle = this.xp > 50 ? '#ff00ff' : '#ffff00';
      ctx.shadowBlur = 5; ctx.shadowColor = ctx.fillStyle as string;
      ctx.beginPath(); ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

export class ErrorBoundary extends Component<any, any> {
  constructor(props: any) {
    super(props);
    (this as any).state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("ErrorBoundary caught an error", error, errorInfo);
  }

  render() {
    if ((this as any).state.hasError) {
      return (
        <div className="min-h-screen bg-black flex flex-col items-center justify-center p-8 text-center">
          <ShieldAlert size={64} className="text-red-500 mb-6" />
          <h1 className="text-2xl font-black text-white mb-4 uppercase tracking-widest">SYSTEM ERROR</h1>
          <p className="text-zinc-500 text-sm max-w-md mb-8">
            An unexpected error occurred in the grid. Please restart the session.
          </p>
          <button 
            onClick={() => window.location.reload()}
            className="px-8 py-3 bg-white text-black font-black rounded-xl hover:bg-zinc-200 transition-all"
          >
            REBOOT SYSTEM
          </button>
        </div>
      );
    }

    return (this as any).props.children;
  }
}

// --- Main Component ---

interface UserProfile {
  uid: string;
  username: string;
  role: 'admin' | 'user';
  guildId?: string;
  guildJoinedAt?: any;
}

interface Guild {
  id: string;
  name: string;
  leaderId: string;
  leaderName: string;
  members: string[]; // uids
  perkSlots: Equipment[]; // max 4
  description: string;
  createdAt: any;
}

interface GuildMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: any;
}

interface GuildRaid {
  bossHp: number;
  maxBossHp: number;
  players: { [uid: string]: { x: number, y: number, hp: number, username: string, lastSeen: any } };
  status: 'active' | 'inactive';
}

interface ChatMessageData {
  id: string;
  text: string;
  senderUid: string;
  senderName: string;
  timestamp: any;
}

export default function App() {
  const [firebaseUser, loading] = useAuthState(auth);

  // Local user (stored in localStorage, no Firebase auth needed)
  const [localUser, setLocalUser] = useState<{ uid: string; email: string | null; displayName: string | null } | null>(() => {
    try { return JSON.parse(localStorage.getItem('neon_local_user') || 'null'); } catch { return null; }
  });


  const user = firebaseUser || localUser;
  const isLocalUser = !!user?.uid?.startsWith('local_');

  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isLoginMode, setIsLoginMode] = useState(true);
  const [loginId, setLoginId] = useState('');
  const [loginPw, setLoginPw] = useState('');
  const [authError, setAuthError] = useState('');
  const [loginCooldown, setLoginCooldown] = useState(0);

  const validatePassword = (pw: string) => {
    return null;
  };

  // Simple hash for local password storage (game-level security)
  const simpleHash = (str: string): string => {
    let h = 5381;
    for (let i = 0; i < str.length; i++) { h = ((h << 5) + h) + str.charCodeAt(i); h = h & h; }
    return (h >>> 0).toString(36);
  };

  const generateUid = (): string => 'local_' + Date.now().toString(36) + Math.random().toString(36).slice(2);

  useEffect(() => {
    if (loginCooldown > 0) {
      const timer = setTimeout(() => setLoginCooldown(loginCooldown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [loginCooldown]);
  const [showChat, setShowChat] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessageData[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    globalSetSystemMessage = setSystemMessage;
    return () => { globalSetSystemMessage = null; };
  }, []);

  useEffect(() => {
    if (user) {
      const fetchProfile = async (retryCount = 0) => {
        try {
          const docRef = doc(db, 'users', user.uid);
          const docSnap = await getDoc(docRef);
          if (docSnap.exists()) {
            const data = docSnap.data() as UserProfile;
            const expectedRole = (user.email === 'iangood090@gmail.com' || user.email === 'admin@neon-striker.com') ? 'admin' : 'user';
            if (data.role !== expectedRole) {
              data.role = expectedRole;
              await updateDoc(docRef, { role: expectedRole });
            }
            setUserProfile(data);
          } else {
            const newUserProfile: UserProfile = {
              uid: user.uid,
              username: user.displayName || 'Pilot',
              role: (user.email === 'iangood090@gmail.com' || user.email === 'admin@neon-striker.com') ? 'admin' : 'user'
            };
            await setDoc(docRef, { ...newUserProfile, email: user.email || '', createdAt: new Date().toISOString() });
            setUserProfile(newUserProfile);
          }
        } catch (err: any) {
          // Auth token may not have propagated to Firestore yet — retry once after a short delay
          if (retryCount === 0 && (err?.code === 'permission-denied' || err?.message?.includes('Missing or insufficient permissions'))) {
            setTimeout(() => fetchProfile(1), 1500);
            return;
          }
          console.warn("Using default profile due to Firestore error", err);
          setUserProfile({
            uid: user.uid,
            username: user.displayName || 'Pilot',
            role: (user.email === 'iangood090@gmail.com' || user.email === 'admin@neon-striker.com') ? 'admin' : 'user'
          });
        }
      };
      fetchProfile();
    } else {
      setUserProfile(null);
    }
  }, [user]);

  useEffect(() => {
    if (showChat && user) {
      const q = query(collection(db, 'messages'), orderBy('timestamp', 'asc'), limit(50));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const msgs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as ChatMessageData));
        setChatMessages(msgs);
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, 'messages');
      });
      return () => unsubscribe();
    }
  }, [showChat, user]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const handleAuth = (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    const id = loginId.trim();
    const pw = loginPw;
    if (!id) { setAuthError('Please enter a username.'); return; }
    if (!pw) { setAuthError('Please enter a password.'); return; }

    // All local accounts stored in localStorage
    const stored = JSON.parse(localStorage.getItem('neon_accounts') || '{}');
    const key = id.toLowerCase();

    if (isLoginMode) {
      if (!stored[key]) { setAuthError('Username does not exist.'); return; }
      if (stored[key].pwHash !== simpleHash(pw)) { setAuthError('Incorrect password.'); return; }
      const lu = { uid: stored[key].uid, email: null, displayName: id };
      localStorage.setItem('neon_local_user', JSON.stringify(lu));
      setLocalUser(lu);
      setUserProfile({ uid: stored[key].uid, username: id, role: 'user' });
    } else {
      if (stored[key]) { setAuthError('Username already taken.'); return; }
      const uid = generateUid();
      stored[key] = { uid, pwHash: simpleHash(pw) };
      localStorage.setItem('neon_accounts', JSON.stringify(stored));
      const lu = { uid, email: null, displayName: id };
      localStorage.setItem('neon_local_user', JSON.stringify(lu));
      setLocalUser(lu);
      setUserProfile({ uid, username: id, role: 'user' });
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError('');
    const provider = new GoogleAuthProvider();
    try {
      const result = await signInWithPopup(auth, provider);
      const user = result.user;
      
      // Check if profile exists
      try {
        const userDoc = await getDoc(doc(db, 'users', user.uid));
        if (!userDoc.exists()) {
          const newUser: UserProfile = {
            uid: user.uid,
            username: user.displayName || 'Pilot',
            role: (user.email === 'iangood090@gmail.com' || user.email === 'admin@neon-striker.com') ? 'admin' : 'user'
          };
          await setDoc(doc(db, 'users', user.uid), {
            ...newUser,
            createdAt: new Date().toISOString()
          });
          setUserProfile(newUser);
        } else {
          const data = userDoc.data() as UserProfile;
          const expectedRole = (user.email === 'iangood090@gmail.com' || user.email === 'admin@neon-striker.com') ? 'admin' : 'user';
          if (data.role !== expectedRole) {
            data.role = expectedRole;
            await updateDoc(doc(db, 'users', user.uid), { role: expectedRole });
          }
          setUserProfile(data);
        }
      } catch (firestoreErr) {
        console.warn("Firestore error during login, using default profile", firestoreErr);
        setUserProfile({
          uid: user.uid,
          username: user.displayName || 'Pilot',
          role: (user.email === 'iangood090@gmail.com' || user.email === 'admin@neon-striker.com') ? 'admin' : 'user'
        });
      }
    } catch (err: any) {
      setAuthError(err.message);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || !user || !userProfile) return;

    try {
      await addDoc(collection(db, 'messages'), {
        text: newMessage,
        senderUid: user.uid,
        senderName: userProfile.username,
        timestamp: serverTimestamp()
      });
      setNewMessage('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'messages');
    }
  };

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameLoopRef = useRef<number>(0);
  const keysRef = useRef<Set<string>>(new Set());

  // Game State
  const [currentUpgradeOptions, setCurrentUpgradeOptions] = useState<Upgrade[]>([]);
  const [upgrades, setUpgrades] = useState<Upgrade[]>([
    { id: 'dmg', name: 'Attack Boost', description: 'Increases bullet damage.', icon: <Sword />, level: 0, maxLevel: 10 },
    { id: 'spd', name: 'Move Speed', description: 'Increases player movement speed.', icon: <Zap />, level: 0, maxLevel: 5 },
    { id: 'rate', name: 'Fire Rate', description: 'Reduces the interval between shots.', icon: <Flame />, level: 0, maxLevel: 10 },
    { id: 'orbit', name: 'Neon Blade', description: 'Summons orbiting blades around you.', icon: <Shield />, level: 0, maxLevel: 5 },
    { id: 'regen', name: 'Auto Repair', description: 'Regenerates HP per second.', icon: <Heart />, level: 0, maxLevel: 5 },
    { id: 'pierce', name: 'Pierce Shot', description: 'Bullets pierce through enemies.', icon: <Target />, level: 0, maxLevel: 3 },
    { id: 'multishot', name: 'Multi Shot', description: 'Fires multiple bullets at once.', icon: <Zap className="scale-125" />, level: 0, maxLevel: 3 },
    { id: 'magnet', name: 'Magnet', description: 'Increases gem collection range.', icon: <Target className="scale-75" />, level: 0, maxLevel: 5 },
    { id: 'shield', name: 'Energy Shield', description: 'Creates a barrier that absorbs damage.', icon: <ShieldAlert />, level: 0, maxLevel: 5 },
    { id: 'crit', name: 'Critical Hit', description: 'Chance to deal double damage.', icon: <ZapOff />, level: 0, maxLevel: 5 },
    { id: 'drone', name: 'Support Drone', description: 'Summons a drone that auto-attacks nearby enemies.', icon: <Cpu />, level: 0, maxLevel: 3 },
    { id: 'explosion', name: 'Explosive Shot', description: 'Bullets deal area explosion damage on hit.', icon: <Bomb />, level: 0, maxLevel: 5 },
    { id: 'haste', name: 'Haste', description: 'Temporarily increases speed when gaining XP.', icon: <Activity />, level: 0, maxLevel: 5 },
    { id: 'freeze', name: 'Frost Shot', description: 'Slows enemies temporarily on hit.', icon: <Snowflake />, level: 0, maxLevel: 5 },
    { id: 'firetrail', name: 'Fire Trail', description: 'Leaves a trail of flames that deal damage.', icon: <Flame />, level: 0, maxLevel: 5 },
    { id: 'ghost', name: 'Ghost Form', description: 'Chance to evade enemy attacks.', icon: <Ghost />, level: 0, maxLevel: 5 },
    { id: 'chain', name: 'Chain Lightning', description: 'Bullets bounce between enemies.', icon: <ZapIcon />, level: 0, maxLevel: 5 },
    { id: 'blackhole', name: 'Black Hole', description: 'Generates a black hole that pulls in enemies.', icon: <CircleDot />, level: 0, maxLevel: 3 },
    { id: 'timewarp', name: 'Time Warp', description: 'Temporarily slows down time.', icon: <Timer />, level: 0, maxLevel: 3 },
    { id: 'lifesteal', name: 'Life Steal', description: 'Chance to recover HP on kill.', icon: <Syringe />, level: 0, maxLevel: 5 },
    { id: 'nuke', name: 'Tactical Nuke', description: 'Deals massive damage to all enemies on screen.', icon: <Radiation />, level: 0, maxLevel: 1 },
    { id: 'missile', name: 'Homing Missile', description: 'Fires missiles that track enemies.', icon: <Bomb className="scale-75" />, level: 0, maxLevel: 5 },
    { id: 'aura', name: 'Radiation Aura', description: 'Deals continuous damage to nearby enemies.', icon: <Radiation className="scale-125" />, level: 0, maxLevel: 5 },
  ]);

  const [gameState, setGameState] = useState<GameState>(GameState.HOME);
  const gameStateRef = useRef<GameState>(GameState.HOME);
  useEffect(() => {
    const prev = gameStateRef.current;
    gameStateRef.current = gameState;

    const sdk = window.CrazyGames?.SDK;
    if (!sdk) return;

    const isPlaying = (s: GameState) => s === GameState.PLAYING || s === GameState.PVP_PLAYING;
    if (!isPlaying(prev) && isPlaying(gameState)) {
      sdk.game.gameplayStart();
    } else if (isPlaying(prev) && !isPlaying(gameState)) {
      sdk.game.gameplayStop();
    }
  }, [gameState]);
  const [equipmentTab, setEquipmentTab] = useState<'inventory' | 'enhance' | 'synthesis'>('inventory');
  const [enhanceBase, setEnhanceBase] = useState<Equipment | null>(null);
  const [enhanceMaterials, setEnhanceMaterials] = useState<Equipment[]>([]);
  const [synthesisBase, setSynthesisBase] = useState<Equipment | null>(null);
  const [synthesisMaterial, setSynthesisMaterial] = useState<Equipment | null>(null);
  const [currentStage, setCurrentStage] = useState<StageType>(StageType.FOREST);
  const [score, setScore] = useState(0);
  const [level, setLevel] = useState(1);
  const [xp, setXp] = useState(0);
  const [hp, setHp] = useState(100);
  const [isHandControl, setIsHandControl] = useState(false);
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [gameTime, setGameTime] = useState(0);
  const [isDataLoaded, setIsDataLoaded] = useState(false);
  const loadingFinishedCalledRef = useRef(false);
  useEffect(() => {
    if (isDataLoaded && !loadingFinishedCalledRef.current) {
      loadingFinishedCalledRef.current = true;
      window.CrazyGames?.SDK?.game.loadingFinished();
    }
  }, [isDataLoaded]);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [selectedUserForAdmin, setSelectedUserForAdmin] = useState<UserProfile | null>(null);
  const [selectedUserGameData, setSelectedUserGameData] = useState<any>(null);

  // Guild States
  const [myGuild, setMyGuild] = useState<Guild | null>(null);
  const [allGuilds, setAllGuilds] = useState<Guild[]>([]);
  const [guildMessages, setGuildMessages] = useState<GuildMessage[]>([]);
  const [activeRaid, setActiveRaid] = useState<GuildRaid | null>(null);
  const [showGuildPanel, setShowGuildPanel] = useState(false);
  const [guildError, setGuildError] = useState('');

  useEffect(() => {
    if (guildError) {
      const timer = setTimeout(() => setGuildError(''), 3000);
      return () => clearTimeout(timer);
    }
  }, [guildError]);

  const [inventory, setInventory] = useState<Equipment[]>(() => {
    return [
      { id: 'w1_start', baseId: 'w1', name: 'Basic Laser', type: EquipmentType.WEAPON, rarity: Rarity.COMMON, enhanceLevel: 0, stats: { damage: 1, fireRate: 500 }, description: 'A standard-issue laser weapon.' },
      { id: 'a1_start', baseId: 'a1', name: 'Reinforced Suit', type: EquipmentType.ARMOR, rarity: Rarity.COMMON, enhanceLevel: 0, stats: { hp: 20 }, description: 'Provides basic defense.' },
    ];
  });
  const [equipped, setEquipped] = useState<{ [key in EquipmentType]?: Equipment }>(() => {
    return {
      [EquipmentType.WEAPON]: { id: 'w1_start', baseId: 'w1', name: 'Basic Laser', type: EquipmentType.WEAPON, rarity: Rarity.COMMON, enhanceLevel: 0, stats: { damage: 1, fireRate: 500 }, description: 'A standard-issue laser weapon.' }
    };
  });

  // Load Game Data from Firestore
  useEffect(() => {
    if (user) {
      if (isLocalUser) {
        const localData = localStorage.getItem(`gameData_${user.uid}`);
        if (localData) {
          try {
            const data = JSON.parse(localData);
            if (data.inventory) setInventory(data.inventory);
            if (data.equipped) setEquipped(data.equipped);
            if (data.level) setLevel(data.level);
            if (data.xp) setXp(data.xp);
            if (data.score) setScore(data.score);
            if (data.upgrades) {
              setUpgrades(prev => prev.map(u => {
                const saved = data.upgrades.find((su: any) => su.id === u.id);
                return saved ? { ...u, level: saved.level } : u;
              }));
            }
          } catch (e) {
            console.error("Failed to parse local game data", e);
          }
        }
        setIsDataLoaded(true);
        return;
      }
      const loadGameData = async () => {
        try {
          const docSnap = await getDoc(doc(db, 'gameData', user.uid));
          if (docSnap.exists()) {
            const data = docSnap.data();
            if (data.inventory) setInventory(data.inventory);
            if (data.equipped) setEquipped(data.equipped);
            if (data.level) setLevel(data.level);
            if (data.xp) setXp(data.xp);
            if (data.score) setScore(data.score);
            if (data.upgrades) {
              setUpgrades(prev => prev.map(u => {
                const saved = data.upgrades.find((su: any) => su.id === u.id);
                return saved ? { ...u, level: saved.level } : u;
              }));
            }
          }
          setIsDataLoaded(true);
        } catch (err) {
          console.warn("Loading from localStorage due to Firestore error", err);
          const localData = localStorage.getItem(`gameData_${user.uid}`);
          if (localData) {
            try {
              const data = JSON.parse(localData);
              if (data.inventory) setInventory(data.inventory);
              if (data.equipped) setEquipped(data.equipped);
              if (data.level) setLevel(data.level);
              if (data.xp) setXp(data.xp);
              if (data.score) setScore(data.score);
              if (data.upgrades) {
                setUpgrades(prev => prev.map(u => {
                  const saved = data.upgrades.find((su: any) => su.id === u.id);
                  return saved ? { ...u, level: saved.level } : u;
                }));
              }
            } catch (e) {
              console.error("Failed to parse local game data", e);
            }
          }
          setIsDataLoaded(true);
          handleFirestoreError(err, OperationType.GET, `gameData/${user.uid}`);
        }
      };
      loadGameData();
    } else {
      setIsDataLoaded(false);
    }
  }, [user]);

  // Save Game Data to Firestore
  const lastSavedData = useRef<string>('');
  useEffect(() => {
    // Only save when not in active gameplay to reduce Firestore writes
    if (user && isDataLoaded && (gameState === GameState.HOME || gameState === GameState.EQUIPMENT)) {
      const currentData = JSON.stringify({
        inventory,
        equipped,
        level,
        xp,
        score,
        upgrades: upgrades.map(u => ({ id: u.id, level: u.level })),
        username: userProfile?.username || 'Pilot'
      });

      if (currentData === lastSavedData.current) return;

      const saveGameData = async () => {
        if (isLocalUser) {
          localStorage.setItem(`gameData_${user.uid}`, currentData);
          lastSavedData.current = currentData;
          return;
        }
        try {
          await setDoc(doc(db, 'gameData', user.uid), JSON.parse(currentData));
          lastSavedData.current = currentData;
          localStorage.setItem(`gameData_${user.uid}`, currentData);
        } catch (err) {
          console.warn("Saving to localStorage due to Firestore error", err);
          localStorage.setItem(`gameData_${user.uid}`, currentData);
          lastSavedData.current = currentData;
          handleFirestoreError(err, OperationType.WRITE, `gameData/${user.uid}`);
        }
      };
      const timeout = setTimeout(saveGameData, 5000); // Increased debounce to 5s
      return () => clearTimeout(timeout);
    }
  }, [inventory, equipped, level, xp, score, upgrades, user, isDataLoaded, gameState, userProfile]);

  // Real-time Sync for User (Listen for Admin changes)
  useEffect(() => {
    if (user && !isLocalUser && isDataLoaded) {
      const unsubscribe = onSnapshot(doc(db, 'gameData', user.uid), (snapshot) => {
        if (snapshot.exists() && !snapshot.metadata.hasPendingWrites) {
          const data = snapshot.data();
          
          // Update lastSavedData to prevent immediate re-save
          lastSavedData.current = JSON.stringify(data);

          if (data.inventory) setInventory(data.inventory);
          if (data.equipped) setEquipped(data.equipped);
          if (data.level) setLevel(data.level);
          if (data.xp) setXp(data.xp);
          if (data.score) setScore(data.score);
          if (data.upgrades) {
            setUpgrades(prev => prev.map(u => {
              const remote = data.upgrades.find((ru: any) => ru.id === u.id);
              return remote ? { ...u, level: remote.level } : u;
            }));
          }
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.GET, `gameData/${user.uid}`);
      });
      return () => unsubscribe();
    }
  }, [user, isDataLoaded]);

  // Guild Logic
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    
    const fetchGuilds = async () => {
      const { data, error } = await supabase.from('guilds').select('*, guild_members(user_id)');
      if (data && !error) {
        const guilds = data.map(g => ({
          id: g.id,
          name: g.name,
          description: g.description,
          leaderId: g.leader_id,
          leaderName: g.leader_name,
          members: g.guild_members.map((m: any) => m.user_id),
          perkSlots: g.perk_slots || [],
          createdAt: g.created_at
        }));
        setAllGuilds(guilds);
      }
    };

    fetchGuilds();

    const channel = supabase.channel('public:guilds')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guilds' }, fetchGuilds)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guild_members' }, fetchGuilds)
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured() || !userProfile?.guildId) {
      setMyGuild(null);
      return;
    }

    const fetchMyGuild = async () => {
      const { data, error } = await supabase.from('guilds').select('*, guild_members(user_id)').eq('id', userProfile.guildId).single();
      if (data && !error) {
        setMyGuild({
          id: data.id,
          name: data.name,
          description: data.description,
          leaderId: data.leader_id,
          leaderName: data.leader_name,
          members: data.guild_members.map((m: any) => m.user_id),
          perkSlots: data.perk_slots || [],
          createdAt: data.created_at
        });
      } else {
        setMyGuild(null);
      }
    };

    fetchMyGuild();

    const channel = supabase.channel(`public:guilds:${userProfile.guildId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guilds', filter: `id=eq.${userProfile.guildId}` }, fetchMyGuild)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guild_members', filter: `guild_id=eq.${userProfile.guildId}` }, fetchMyGuild)
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [userProfile?.guildId]);

  useEffect(() => {
    if (myGuild) {
      const q = query(collection(db, 'guildMessages', myGuild.id, 'messages'), orderBy('timestamp', 'asc'), limit(50));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const msgs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as GuildMessage));
        setGuildMessages(msgs);
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, `guildMessages/${userProfile.guildId}/messages`);
      });
      return () => unsubscribe();
    } else {
      setGuildMessages([]);
    }
  }, [myGuild]);

  const createGuild = async (name: string, description: string) => {
    if (!user || !userProfile) return;
    try {
      if (isSupabaseConfigured()) {
        const { data: guildData, error: guildError } = await supabase
          .from('guilds')
          .insert([{ name, description, leader_id: user.uid, leader_name: userProfile.username }])
          .select()
          .single();
          
        if (guildError) throw guildError;
        
        const { error: memberError } = await supabase
          .from('guild_members')
          .insert([{ guild_id: guildData.id, user_id: user.uid, role: 'leader' }]);
          
        if (memberError) throw memberError;

        await updateDoc(doc(db, 'users', user.uid), {
          guildId: guildData.id,
          guildJoinedAt: serverTimestamp()
        });
        setUserProfile(prev => prev ? { ...prev, guildId: guildData.id, guildJoinedAt: new Date() } : null);
      }
    } catch (err: any) {
      setGuildError(err.message || 'Failed to create guild.');
    }
  };

  const joinGuild = async (guildId: string) => {
    if (!user || !userProfile) return;
    try {
      if (isSupabaseConfigured()) {
        const { data: guildData, error: fetchError } = await supabase
          .from('guilds')
          .select('*')
          .eq('id', guildId)
          .single();
          
        if (fetchError || !guildData) return;
        
        let perkItem: Equipment | null = null;
        if (guildData.perk_slots && guildData.perk_slots.length > 0) {
          const randomIndex = Math.floor(Math.random() * guildData.perk_slots.length);
          perkItem = { ...guildData.perk_slots[randomIndex], id: Date.now().toString() + Math.random().toString() };
        }

        const { error: memberError } = await supabase
          .from('guild_members')
          .insert([{ guild_id: guildId, user_id: user.uid, role: 'member' }]);
          
        if (memberError) throw memberError;

        await updateDoc(doc(db, 'users', user.uid), {
          guildId,
          guildJoinedAt: serverTimestamp()
        });

        if (perkItem) {
          setInventory(prev => [...prev, perkItem!]);
        }

        setUserProfile(prev => prev ? { ...prev, guildId, guildJoinedAt: new Date() } : null);
      }
    } catch (err: any) {
      setGuildError(err.message || 'Failed to join guild.');
    }
  };

  const leaveGuild = async () => {
    if (!user || !userProfile || !userProfile.guildId) return;
    
    if (userProfile.guildJoinedAt) {
      const joinedAt = userProfile.guildJoinedAt.toDate ? userProfile.guildJoinedAt.toDate() : new Date(userProfile.guildJoinedAt);
      const threeDaysInMs = 3 * 24 * 60 * 60 * 1000;
      if (Date.now() - joinedAt.getTime() < threeDaysInMs) {
        setGuildError("You must wait 3 days after joining before leaving.");
        return;
      }
    }

    try {
      const guildId = userProfile.guildId;
      if (isSupabaseConfigured()) {
        const { error } = await supabase
          .from('guild_members')
          .delete()
          .eq('guild_id', guildId)
          .eq('user_id', user.uid);
          
        if (error) throw error;

        await updateDoc(doc(db, 'users', user.uid), {
          guildId: deleteField(),
          guildJoinedAt: deleteField()
        });
        
        setUserProfile(prev => {
          if (!prev) return null;
          const { guildId: _, guildJoinedAt: __, ...rest } = prev;
          return rest as UserProfile;
        });
      }
    } catch (err: any) {
      setGuildError(err.message || 'Failed to leave guild.');
    }
  };

  const sendGuildMessage = async (text: string) => {
    if (!user || !userProfile || !userProfile.guildId) return;
    try {
      await addDoc(collection(db, 'guildMessages', userProfile.guildId, 'messages'), {
        senderId: user.uid,
        senderName: userProfile.username,
        text,
        timestamp: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `guildMessages/${userProfile.guildId}`);
    }
  };

  const addGuildPerk = async (item: Equipment) => {
    if (!myGuild || myGuild.leaderId !== user?.uid) return;
    if (myGuild.perkSlots.length >= 4) {
      setGuildError("Maximum of 4 perk slots.");
      return;
    }
    try {
      if (isSupabaseConfigured()) {
        const newPerks = [...myGuild.perkSlots, item];
        
        const { error } = await supabase
          .from('guilds')
          .update({ perk_slots: newPerks })
          .eq('id', myGuild.id);
          
        if (error) throw error;
        
        setInventory(prev => prev.filter(i => i.id !== item.id));
      }
    } catch (err: any) {
      setGuildError(err.message || 'Failed to register perk.');
    }
  };

  const removeGuildPerk = async (item: Equipment) => {
    if (!myGuild || myGuild.leaderId !== user?.uid) return;
    try {
      if (isSupabaseConfigured()) {
        const newPerks = myGuild.perkSlots.filter(p => p.id !== item.id);
        
        const { error } = await supabase
          .from('guilds')
          .update({ perk_slots: newPerks })
          .eq('id', myGuild.id);
          
        if (error) throw error;
        
        setInventory(prev => [...prev, item]);
      }
    } catch (err: any) {
      setGuildError(err.message || 'Failed to remove perk.');
    }
  };
  // Raid Logic
  useEffect(() => {
    if (myGuild) {
      const unsubscribe = onSnapshot(doc(db, 'guildRaids', myGuild.id), (snapshot) => {
        if (snapshot.exists()) {
          setActiveRaid(snapshot.data() as GuildRaid);
        } else {
          setActiveRaid(null);
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.GET, `guildRaids/${myGuild.id}`);
      });
      return () => unsubscribe();
    }
  }, [myGuild]);

  const startRaid = async () => {
    if (!myGuild || myGuild.leaderId !== user?.uid) return;
    try {
      const maxHp = 5000; // Giant Raid Boss HP
      await setDoc(doc(db, 'guildRaids', myGuild.id), {
        bossHp: maxHp,
        maxBossHp: maxHp,
        players: {},
        status: 'active'
      });
      
      // Reset stats for raid
      const armor = equipped.armor;
      const armorHp = armor ? (armor.stats.hp || 0) + (armor.enhanceLevel * 5) : 0;
      const baseHp = 100 + (upgrades.find(u => u.id === 'maxHp')?.level || 0) * 20 + armorHp;
      statsRef.current = { score: 0, level: 1, xp: 0, hp: baseHp, nextXp: 80, shake: 0, lastBossLevel: 0, bossDefeated: false };
      setScore(0); setLevel(1); setXp(0); setHp(baseHp);
      setUpgrades(prev => prev.map(u => ({ ...u, level: 0 })));
      enemiesRef.current = []; bulletsRef.current = []; gemsRef.current = []; particlesRef.current = [];
      bossesRef.current = [];
      
      setGameState(GameState.PLAYING);
      setCurrentStage(StageType.DEEP_CITY); // Use Deep City as base for Raid
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `guildRaids/${myGuild.id}`);
    }
  };

  const joinRaid = () => {
    if (!myGuild || !activeRaid || activeRaid.status !== 'active') return;
    
    // Reset stats for raid
    const armor = equipped.armor;
    const armorHp = armor ? (armor.stats.hp || 0) + (armor.enhanceLevel * 5) : 0;
    const baseHp = 100 + (upgrades.find(u => u.id === 'maxHp')?.level || 0) * 20 + armorHp;
    statsRef.current = { score: 0, level: 1, xp: 0, hp: baseHp, nextXp: 80, shake: 0, lastBossLevel: 0, bossDefeated: false };
    setScore(0); setLevel(1); setXp(0); setHp(baseHp);
    setUpgrades(prev => prev.map(u => ({ ...u, level: 0 })));
    enemiesRef.current = []; bulletsRef.current = []; gemsRef.current = []; particlesRef.current = [];
    bossesRef.current = [];
    
    setGameState(GameState.PLAYING);
    setCurrentStage(StageType.DEEP_CITY);
  };

  const updateRaidPosition = async (x: number, y: number, hp: number) => {
    if (!myGuild || !user || !activeRaid || activeRaid.status !== 'active') return;
    try {
      await updateDoc(doc(db, 'guildRaids', myGuild.id), {
        [`players.${user.uid}`]: {
          x, y, hp,
          username: userProfile?.username || 'Unknown',
          lastSeen: serverTimestamp()
        }
      });
    } catch (err) {
      // Silent fail for position updates to avoid spamming errors
    }
  };

  const damageRaidBoss = async (damage: number) => {
    if (!myGuild || !activeRaid || activeRaid.status !== 'active') return;
    try {
      const newHp = Math.max(0, activeRaid.bossHp - damage);
      await updateDoc(doc(db, 'guildRaids', myGuild.id), {
        bossHp: newHp,
        status: newHp <= 0 ? 'inactive' : 'active'
      });
    } catch (err) {
      // Silent fail
    }
  };
  useEffect(() => {
    let unsubscribe: () => void = () => {};
    if (userProfile?.role === 'admin' && showAdminPanel) {
      console.log("Fetching all users for admin panel...");
      unsubscribe = onSnapshot(collection(db, 'users'), (snapshot) => {
        const users = snapshot.docs.map(doc => doc.data() as UserProfile);
        console.log(`Fetched ${users.length} users`);
        setAllUsers(users);
      }, (err) => {
        console.error("Admin user fetch error:", err);
        handleFirestoreError(err, OperationType.LIST, 'users');
      });
    }
    return () => unsubscribe();
  }, [userProfile, showAdminPanel]);

  useEffect(() => {
    let unsubscribe: () => void = () => {};
    if (userProfile?.role === 'admin' && showAdminPanel && selectedUserForAdmin) {
      unsubscribe = onSnapshot(doc(db, 'gameData', selectedUserForAdmin.uid), (snapshot) => {
        if (snapshot.exists()) {
          setSelectedUserGameData(snapshot.data());
        } else {
          setSelectedUserGameData({
            inventory: [],
            equipped: {},
            level: 1,
            xp: 0,
            score: 0,
            upgrades: upgrades.map(u => ({ id: u.id, level: 0 }))
          });
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.GET, `gameData/${selectedUserForAdmin.uid}`);
      });
    }
    return () => unsubscribe();
  }, [userProfile, showAdminPanel, selectedUserForAdmin]);

  const updateSelectedUserGameData = async () => {
    if (!selectedUserForAdmin || !selectedUserGameData) return;
    try {
      await setDoc(doc(db, 'gameData', selectedUserForAdmin.uid), selectedUserGameData);
      // alert("User data updated successfully!"); // Removed for real-time feel
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `gameData/${selectedUserForAdmin.uid}`);
    }
  };

  // Logic Refs
  const videoRef = useRef<HTMLVideoElement>(null);
  const handPosRef = useRef<{ x: number, y: number } | null>(null);
  const cameraRef = useRef<GameCamera>({ x: 0, y: 0 });
  const playerRef = useRef({ 
    x: 0, y: 0, speed: 5, radius: 20, lastShot: 0, lastRegen: 0, 
    shieldHp: 0, lastShieldRegen: 0, droneLastShot: 0, hasteTimer: 0,
    lastFireTrail: 0, lastBlackHole: 0, lastTimeWarp: 0, nukeKills: 0,
    timeWarpActive: 0, lastMissile: 0
  });
  const enemiesRef = useRef<Enemy[]>([]);
  const bossesRef = useRef<Boss[]>([]);
  const bulletsRef = useRef<Bullet[]>([]);
  const gemsRef = useRef<Gem[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const pvpOpponentRef = useRef<any>(null);
  const pvpMatchIdRef = useRef<string | null>(null);
  const pvpRoleRef = useRef<'player1' | 'player2'>('player1');
  const oppLastShotRef = useRef<number>(0);
  const lastSyncRef = useRef<number>(0);
  const pvpTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const pvpUnsubscribeRef = useRef<() => void>();
  const pvpPlayerDataRef = useRef<any>(null);
  const [pvpMatchId, setPvPMatchId] = useState<string | null>(null);
  const [pvpOpponent, setPvPOpponent] = useState<any>(null);
  const socketRef = useRef<Socket | null>(null);

  // Initialize Socket.IO
  useEffect(() => {
    const socketUrl = import.meta.env.VITE_SOCKET_URL as string | undefined;
    if (!socketUrl) return;
    const socket = io(socketUrl, { reconnection: false, timeout: 3000 });
    socketRef.current = socket;

    socket.on('pvp:ready', () => {
      console.log('PvP Match Ready!');
    });

    socket.on('pvp:opponentMove', ({ role, x, y, hp }) => {
      if (pvpOpponentRef.current) {
        pvpOpponentRef.current.x = x;
        pvpOpponentRef.current.y = y;
        pvpOpponentRef.current.hp = hp;
        
        // Also update state for rendering
        setPvPOpponent((prev: any) => prev ? ({ ...prev, x, y, hp }) : null);
      }
    });

    socket.on('pvp:opponentShoot', ({ x, y, angle, damage, pierceCount }) => {
      // Use the Bullet class and push to the main bulletsRef
      const bullet = new Bullet(x, y, angle, 12, damage, true, pierceCount || 0);
      bulletsRef.current.push(bullet);
    });

    socket.on('pvp:matchEnded', ({ winnerUid }) => {
      if (user && winnerUid === user.uid) {
        setGameState(GameState.PVP_VICTORY);
      } else {
        setGameState(GameState.PVP_GAME_OVER);
      }
    });

    socket.on('pvp:opponentDisconnected', () => {
      setSystemMessage('Opponent disconnected.');
      setTimeout(() => {
        setSystemMessage(null);
        setGameState(GameState.HOME);
      }, 3000);
    });

    return () => {
      socket.disconnect();
    };
  }, [user]);

  const [systemMessage, setSystemMessage] = useState<string | null>(null);
  const statsRef = useRef({ score: 0, level: 1, xp: 0, hp: 100, nextXp: 100, shake: 0, lastBossLevel: 0, bossDefeated: false });

  // --- Initialization ---

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+W / Cmd+W prevent tab close
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyW') {
        e.preventDefault();
        return;
      }
      // Escape → return to home while playing
      if (e.code === 'Escape' && gameStateRef.current === GameState.PLAYING) {
        e.preventDefault();
        setGameState(GameState.HOME);
        return;
      }
      keysRef.current.add(e.code);
    };
    const handleKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    
    const canvas = canvasRef.current;
    const resize = () => {
      if (canvas) {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        playerRef.current.x = canvas.width / 2;
        playerRef.current.y = canvas.height / 2;
      }
    };
    window.addEventListener('resize', resize);
    resize();

    const observer = new ResizeObserver(() => resize());
    observer.observe(document.body);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('resize', resize);
      observer.disconnect();
    };
  }, []);

  // --- Hand Tracking Setup ---
  useEffect(() => {
    if (!isHandControl || !videoRef.current) return;

    let camera: any = null;
    let hands: any = null;

    const setupHands = async () => {
      try {
        hands = new Hands({
          locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
        });

        hands.setOptions({
          maxNumHands: 1,
          modelComplexity: 1,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });

        hands.onResults((results: Results) => {
          if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
            const landmark = results.multiHandLandmarks[0][8]; 
            handPosRef.current = {
              x: (1 - landmark.x) * window.innerWidth,
              y: landmark.y * window.innerHeight
            };
          } else {
            handPosRef.current = null;
          }
        });

        camera = new Camera(videoRef.current!, {
          onFrame: async () => {
            if (videoRef.current && hands) {
              await hands.send({ image: videoRef.current });
            }
          },
          width: 640,
          height: 480,
        });

        await camera.start();
        setIsCameraReady(true);
      } catch (err) {
        console.error("Hand tracking setup failed:", err);
      }
    };

    setupHands();

    return () => {
      if (camera) camera.stop();
      if (hands) hands.close();
      setIsCameraReady(false);
    };
  }, [isHandControl]);

  // --- Game Loop ---

  const updateGame = useCallback((time: number) => {
    if (gameState !== GameState.PLAYING && gameState !== GameState.BOSS_INTRO && gameState !== GameState.PVP_PLAYING) return;

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    ctx.save();
    // Screen Shake
    let shakeX = 0;
    let shakeY = 0;
    if (statsRef.current.shake > 0) {
      shakeX = (Math.random() - 0.5) * statsRef.current.shake;
      shakeY = (Math.random() - 0.5) * statsRef.current.shake;
      ctx.translate(shakeX, shakeY);
      statsRef.current.shake *= 0.9;
    }

    // Clear entire canvas including potential shake margins
    ctx.clearRect(-100, -100, canvas.width + 200, canvas.height + 200);

    // 1. Player Movement
    const p = playerRef.current;
    const hasteLevel = upgrades.find(u => u.id === 'haste')?.level || 0;
    const droneLevel = upgrades.find(u => u.id === 'drone')?.level || 0;
    const orbitLevel = upgrades.find(u => u.id === 'orbit')?.level || 0;
    const shieldLevel = upgrades.find(u => u.id === 'shield')?.level || 0;
    const fireTrailLevel = upgrades.find(u => u.id === 'firetrail')?.level || 0;
    const regenLevel = upgrades.find(u => u.id === 'regen')?.level || 0;
    const ghostLevel = upgrades.find(u => u.id === 'ghost')?.level || 0;
    const freezeLevel = upgrades.find(u => u.id === 'freeze')?.level || 0;
    const explosionLevel = upgrades.find(u => u.id === 'explosion')?.level || 0;
    const critLevel = upgrades.find(u => u.id === 'crit')?.level || 0;
    const magnetLevel = upgrades.find(u => u.id === 'magnet')?.level || 0;
    const spdLevel = upgrades.find(u => u.id === 'spd')?.level || 0;
    const rateLevel = upgrades.find(u => u.id === 'rate')?.level || 0;
    const dmgLevel = upgrades.find(u => u.id === 'dmg')?.level || 0;
    const multishotLevel = upgrades.find(u => u.id === 'multishot')?.level || 0;
    const pierceLevel = upgrades.find(u => u.id === 'pierce')?.level || 0;
    const chainLevel = upgrades.find(u => u.id === 'chain')?.level || 0;
    const blackHoleLevel = upgrades.find(u => u.id === 'blackhole')?.level || 0;
    const timeWarpLevel = upgrades.find(u => u.id === 'timewarp')?.level || 0;
    const lifeStealLevel = upgrades.find(u => u.id === 'lifesteal')?.level || 0;
    const nukeLevel = upgrades.find(u => u.id === 'nuke')?.level || 0;
    const missileLevel = upgrades.find(u => u.id === 'missile')?.level || 0;
    const auraLevel = upgrades.find(u => u.id === 'aura')?.level || 0;

    const weaponStats = equipped[EquipmentType.WEAPON]?.stats || { damage: 1, fireRate: 500 };
    const armorStats = equipped[EquipmentType.ARMOR]?.stats || { hp: 0, speed: 0 };
    const accStats = equipped[EquipmentType.ACCESSORY]?.stats || { damage: 0, critChance: 0 };

    // Timer update
    if (gameState === GameState.PLAYING) {
      setGameTime(prev => prev + 1/60);
    }

    // Boss Spawn Logic
    const bossSpawnTime = currentStage === StageType.DEEP_CITY ? 900 : (currentStage === StageType.CITY ? 600 : 300);
    if (currentStage !== StageType.STORY_2_1 && gameTime >= bossSpawnTime && bossesRef.current.length === 0 && statsRef.current.lastBossLevel !== -1) {
      statsRef.current.lastBossLevel = -1; // Mark boss as spawned
      setGameState(GameState.BOSS_INTRO);
      setTimeout(() => {
        const p = playerRef.current;
        bossesRef.current = [new Boss(p.x, p.y - 500, statsRef.current.level, currentStage)];
        setGameState(GameState.PLAYING);
      }, 3000);
    }

    // Story 2-1 Boss Spawn Logic
    if (currentStage === StageType.STORY_2_1) {
      if (gameTime >= 240 && bossesRef.current.length === 0 && statsRef.current.lastBossLevel === 0) {
        statsRef.current.lastBossLevel = -1;
        setGameState(GameState.BOSS_INTRO);
        setTimeout(() => {
          const p = playerRef.current;
          bossesRef.current.push(new Boss(p.x, p.y - 500, statsRef.current.level, StageType.STORY_2_1));
          setGameState(GameState.PLAYING);
        }, 3000);
      }
    }

    const hasteBonus = (p.hasteTimer > 0) ? 2 + hasteLevel * 0.5 : 0;
    if (p.hasteTimer > 0) p.hasteTimer -= 16; // Approx 60fps

    // Time Warp Logic
    if (timeWarpLevel > 0 && time - p.lastTimeWarp > (15000 - timeWarpLevel * 2000)) {
      p.timeWarpActive = 3000; // 3 seconds slow
      p.lastTimeWarp = time;
      statsRef.current.shake = 15;
    }
    if (p.timeWarpActive > 0) p.timeWarpActive -= 16;

    let moveSpeed = p.speed + spdLevel * 0.8 + (armorStats.speed || 0) + (accStats.speed || 0);
    moveSpeed = Math.min(moveSpeed, 15); // Cap base speed to 15
    moveSpeed += hasteBonus; // Haste can exceed cap slightly

    // Keyboard Control (WASD + Arrow keys + AZERTY layout: ZQSD)
    if (keysRef.current.has('KeyW') || keysRef.current.has('ArrowUp')    || keysRef.current.has('KeyZ')) p.y -= moveSpeed;
    if (keysRef.current.has('KeyS') || keysRef.current.has('ArrowDown'))                                  p.y += moveSpeed;
    if (keysRef.current.has('KeyA') || keysRef.current.has('ArrowLeft')  || keysRef.current.has('KeyQ')) p.x -= moveSpeed;
    if (keysRef.current.has('KeyD') || keysRef.current.has('ArrowRight'))                                 p.x += moveSpeed;

    // Hand Control (Follow hand relative to screen)
    if (isHandControl && handPosRef.current) {
      const worldHandX = handPosRef.current.x + cameraRef.current.x;
      const worldHandY = handPosRef.current.y + cameraRef.current.y;
      const dx = worldHandX - p.x;
      const dy = worldHandY - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 15) {
        const angle = Math.atan2(dy, dx);
        // Smoother movement
        const lerpFactor = 0.15;
        p.x += Math.cos(angle) * moveSpeed * 1.3;
        p.y += Math.sin(angle) * moveSpeed * 1.3;
      }
    }

    // Fire Trail
    if (fireTrailLevel > 0 && time - p.lastFireTrail > 200) {
      for (let i = 0; i < 3; i++) {
        const part = new Particle(p.x, p.y, '#ff4400', 4);
        part.life = 2.0;
        particlesRef.current.push(part);
      }
      p.lastFireTrail = time;
    }

    // Black Hole Logic
    if (blackHoleLevel > 0 && time - p.lastBlackHole > 8000) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 200;
      const bx = p.x + Math.cos(angle) * dist;
      const by = p.y + Math.sin(angle) * dist;
      
      // Visual effect for black hole
      for (let i = 0; i < 20; i++) {
        const part = new Particle(bx, by, '#aa00ff', 5);
        part.life = 3.0;
        particlesRef.current.push(part);
      }
      
      enemiesRef.current.forEach(e => {
        const d = Math.hypot(e.x - bx, e.y - by);
        if (d < 300) {
          const a = Math.atan2(by - e.y, bx - e.x);
          e.x += Math.cos(a) * 5;
          e.y += Math.sin(a) * 5;
          e.hp -= blackHoleLevel * 2;
        }
      });
      p.lastBlackHole = time;
    }

    // Missile Logic
    if (missileLevel > 0 && time - p.lastMissile > (3000 - missileLevel * 400)) {
      let target: Enemy | Boss | null = null;
      let minDist = 600;
      enemiesRef.current.forEach(e => {
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d < minDist) { minDist = d; target = e; }
      });
      bossesRef.current.forEach(boss => {
        const d = Math.hypot(boss.x - p.x, boss.y - p.y);
        if (d < minDist) { target = boss; minDist = d; }
      });
      if (target) {
        const angle = Math.atan2(target.y - p.y, target.x - p.x);
        bulletsRef.current.push(new Bullet(p.x, p.y, angle, 8, 5 + missileLevel * 2, false, 0));
        p.lastMissile = time;
      }
    }

    // Aura Logic
    if (auraLevel > 0) {
      const auraRadius = 100 + auraLevel * 20;
      enemiesRef.current.forEach(e => {
        if (Math.hypot(e.x - p.x, e.y - p.y) < auraRadius) {
          e.hp -= auraLevel * 0.05;
        }
      });
      // Visual aura
      ctx.strokeStyle = 'rgba(0, 255, 255, 0.2)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, auraRadius, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Camera Follow
    cameraRef.current.x = p.x - canvas.width / 2;
    cameraRef.current.y = p.y - canvas.height / 2;

    // Real-time PvP Sync
    if (gameState === GameState.PVP_PLAYING && pvpMatchIdRef.current) {
      if (time - lastSyncRef.current > 30) { // 33fps sync
        socketRef.current?.emit('pvp:move', {
          matchId: pvpMatchIdRef.current,
          role: pvpRoleRef.current,
          x: p.x,
          y: p.y,
          hp: statsRef.current.hp
        });
        lastSyncRef.current = time;
      }
    }

    // Regen & Shield
    if (regenLevel > 0 && time - p.lastRegen > 2000) {
      statsRef.current.hp = Math.min(100, statsRef.current.hp + regenLevel * 0.5);
      setHp(statsRef.current.hp);
      p.lastRegen = time;
    }

    const maxShield = shieldLevel * 20;
    if (shieldLevel > 0 && time - p.lastShieldRegen > 3000) {
      p.shieldHp = Math.min(maxShield, p.shieldHp + 5);
      p.lastShieldRegen = time;
    }

    // 2. Shooting (Auto-aim nearest)
    const baseFireRate = weaponStats.fireRate || 500;
    const fireRate = Math.max(100, baseFireRate - rateLevel * 40);
    
    // Drone logic
    if (droneLevel > 0 && time - p.droneLastShot > 800) {
      let droneTarget: { x: number, y: number } | null = null;
      let dMinDist = 500;
      if (gameState === GameState.PVP_PLAYING && pvpOpponentRef.current) {
        const d = Math.hypot(pvpOpponentRef.current.x - p.x, pvpOpponentRef.current.y - p.y);
        if (d < dMinDist) { dMinDist = d; droneTarget = pvpOpponentRef.current; }
      } else {
        enemiesRef.current.forEach(e => {
          const d = Math.hypot(e.x - p.x, e.y - p.y);
          if (d < dMinDist) { dMinDist = d; droneTarget = e; }
        });
      }
      if (droneTarget) {
        const angle = Math.atan2(droneTarget.y - p.y, droneTarget.x - p.x);
        bulletsRef.current.push(new Bullet(p.x, p.y, angle, 10, 1, false, 0));
        p.droneLastShot = time;
      }
    }

    if (time - p.lastShot > fireRate) {
      let target: { x: number, y: number } | null = null;
      let minDist = 800; // Max range

      if (gameState === GameState.PVP_PLAYING && pvpOpponentRef.current) {
        const d = Math.hypot(pvpOpponentRef.current.x - p.x, pvpOpponentRef.current.y - p.y);
        if (d < minDist) { target = pvpOpponentRef.current; minDist = d; }
      } else {
        // Check boss first
        bossesRef.current.forEach(boss => {
          const d = Math.hypot(boss.x - p.x, boss.y - p.y);
          if (d < minDist) { target = boss; minDist = d; }
        });
        
        enemiesRef.current.forEach(e => {
          const d = Math.hypot(e.x - p.x, e.y - p.y);
          if (d < minDist) { minDist = d; target = e; }
        });
      }

      if (target) {
        const angle = Math.atan2(target.y - p.y, target.x - p.x);
        const baseDmg = weaponStats.damage || 1;
        const bonusDmg = accStats.damage || 0;
        let dmg = (baseDmg + bonusDmg) + dmgLevel * 0.5;
        
        // Crit logic
        const baseCrit = accStats.critChance || 0;
        if (Math.random() < (baseCrit + critLevel * 0.1)) {
          dmg *= 2;
          particlesRef.current.push(new Particle(p.x, p.y, '#ff0', 4));
        }

        const bulletCount = 1 + multishotLevel;
        const spread = 0.2;

        for (let i = 0; i < bulletCount; i++) {
          const finalAngle = angle + (i - (bulletCount - 1) / 2) * spread;
          bulletsRef.current.push(new Bullet(p.x, p.y, finalAngle, 12, dmg, false, pierceLevel));
          
          // Emit shoot event for PvP
          if (gameState === GameState.PVP_PLAYING && pvpMatchIdRef.current) {
            socketRef.current?.emit('pvp:shoot', {
              matchId: pvpMatchIdRef.current,
              x: p.x,
              y: p.y,
              angle: finalAngle,
              damage: dmg,
              pierceCount: pierceLevel
            });
          }
        }
        p.lastShot = time;
      }
    }

    // 3. Update Bullets
    bulletsRef.current = bulletsRef.current.filter(b => {
      b.update();
      
      if (b.isEnemy) {
        if (Math.hypot(b.x - p.x, b.y - p.y) < p.radius + 5) {
          // Ghost dodge
          if (Math.random() < ghostLevel * 0.05) {
             particlesRef.current.push(new Particle(p.x, p.y, '#888', 3));
             return false;
          }

          // Shield absorption
          if (p.shieldHp > 0) {
            p.shieldHp -= b.damage;
            if (p.shieldHp < 0) {
              statsRef.current.hp += p.shieldHp; // Subtract overflow
              p.shieldHp = 0;
            }
          } else {
            statsRef.current.hp -= b.damage;
          }

          setHp(Math.max(0, statsRef.current.hp));
          statsRef.current.shake = 10;
          if (statsRef.current.hp <= 0) {
            if (gameState === GameState.PVP_PLAYING && pvpMatchIdRef.current && pvpOpponentRef.current) {
              socketRef.current?.emit('pvp:end', {
                matchId: pvpMatchIdRef.current,
                winnerUid: pvpOpponentRef.current.uid
              });
              
              updateDoc(doc(db, 'pvpMatches', pvpMatchIdRef.current), {
                status: 'finished',
                winner: pvpOpponentRef.current.uid
              }).catch(() => {});
            } else {
              setGameState(GameState.GAME_OVER);
            }
          }
          return false;
        }
      } else {
        if (gameState === GameState.PVP_PLAYING && pvpOpponentRef.current) {
          const opp = pvpOpponentRef.current;
          if (Math.hypot(b.x - opp.x, b.y - opp.y) < 25) {
            for (let i = 0; i < 2; i++) particlesRef.current.push(new Particle(b.x, b.y, '#fff'));
            
            if (b.pierceCount > 0) { b.pierceCount--; }
            else return false;
          }
        } else {
          // Player bullet vs Boss
          let hitBoss = false;
          bossesRef.current.forEach(boss => {
            if (hitBoss) return;
            if (Math.hypot(b.x - boss.x, b.y - boss.y) < boss.radius) {
              boss.hp -= b.damage;
              for (let i = 0; i < 2; i++) particlesRef.current.push(new Particle(b.x, b.y, '#fff'));
              if (b.pierceCount > 0) { b.pierceCount--; hitBoss = true; }
              else hitBoss = true;
            }
          });
          if (hitBoss && b.pierceCount <= 0) return false;

          // Player bullet vs Enemies
          for (const e of enemiesRef.current) {
          if (Math.hypot(b.x - e.x, b.y - e.y) < e.radius + 5) {
            e.hp -= b.damage;
            
            // Chain Lightning
            if (chainLevel > 0) {
              let chainCount = chainLevel;
              let currentEnemy = e;
              const visited = new Set([e]);
              
              while (chainCount > 0) {
                let nextEnemy = null;
                let nextDist = 200;
                enemiesRef.current.forEach(other => {
                  if (!visited.has(other)) {
                    const d = Math.hypot(other.x - currentEnemy.x, other.y - currentEnemy.y);
                    if (d < nextDist) { nextDist = d; nextEnemy = other; }
                  }
                });
                
                if (nextEnemy) {
                  nextEnemy.hp -= b.damage * 0.5;
                  // Draw lightning line
                  ctx.strokeStyle = '#00ffff';
                  ctx.lineWidth = 2;
                  ctx.beginPath();
                  ctx.moveTo(currentEnemy.x, currentEnemy.y);
                  ctx.lineTo(nextEnemy.x, nextEnemy.y);
                  ctx.stroke();
                  
                  visited.add(nextEnemy);
                  currentEnemy = nextEnemy;
                  chainCount--;
                } else break;
              }
            }

            // Freeze logic
            if (freezeLevel > 0) {
              e.speed *= (1 - freezeLevel * 0.1);
              e.color = '#00ffff';
            }

            // Explosion logic
            if (explosionLevel > 0) {
              const explosionRadius = 60 + explosionLevel * 10;
              enemiesRef.current.forEach(other => {
                if (other !== e && Math.hypot(other.x - b.x, other.y - b.y) < explosionRadius) {
                  other.hp -= b.damage * 0.5;
                }
              });
              for (let i = 0; i < 5; i++) particlesRef.current.push(new Particle(b.x, b.y, '#ff4400', 3));
            }

            for (let i = 0; i < 3; i++) particlesRef.current.push(new Particle(b.x, b.y, b.color));
            if (b.pierceCount > 0) { b.pierceCount--; return true; }
            return false;
          }
        }
        }
      }
      // Cleanup far away bullets
      return Math.hypot(b.x - p.x, b.y - p.y) < 1200;
    });

    // 4. Update Enemies & Spawning
    if (gameState !== GameState.PVP_PLAYING) {
      if (bossesRef.current.length === 0 || currentStage === StageType.STORY_2_1) {
      let baseChance = currentStage === StageType.FOREST ? 0.05 : 0.10;
      if (currentStage === StageType.STORY_2_1) baseChance = 0.016; // 60% reduction from 0.04
      
      const timeBonus = Math.floor(gameTime / 60) * 0.025;
      const spawnChance = baseChance + statsRef.current.level * 0.01 + timeBonus;
      
      let maxEnemies = currentStage === StageType.CITY ? 70 + level * 6 : 45 + level * 4;
      if (currentStage === StageType.STORY_2_1) maxEnemies = 15 + level * 1; // 60% reduction

      if (Math.random() < spawnChance && enemiesRef.current.length < maxEnemies) {
        const angle = Math.random() * Math.PI * 2;
        const dist = 800; 
        const ex = p.x + Math.cos(angle) * dist;
        const ey = p.y + Math.sin(angle) * dist;
        
        let type = EnemyType.BASIC;
        const r = Math.random();
        
        if (currentStage === StageType.FOREST) {
          if (statsRef.current.level >= 2 && r < 0.2) type = EnemyType.FAST;
          if (statsRef.current.level >= 4 && r < 0.3) type = EnemyType.TANK;
          if (statsRef.current.level >= 6 && r < 0.4) type = EnemyType.SHOOTER;
          if (statsRef.current.level >= 8 && r < 0.5) type = EnemyType.EXPLOSIVE;
          if (statsRef.current.level >= 10 && r < 0.6) type = EnemyType.SWARM;
        } else if (currentStage === StageType.CITY) {
          // City stage is harder
          if (r < 0.2) type = EnemyType.FAST;
          if (r < 0.4) type = EnemyType.DRONE;
          if (statsRef.current.level >= 3 && r < 0.6) type = EnemyType.SHIELDED;
          if (statsRef.current.level >= 5 && r < 0.8) type = EnemyType.ROBOT;
          if (statsRef.current.level >= 7) type = EnemyType.SHOOTER;
        } else {
          // Deep City is extreme
          if (r < 0.4) type = EnemyType.SHOOTER; // More shooters
          else if (r < 0.5) type = EnemyType.SWARM;
          else if (r < 0.6) type = EnemyType.FAST;
          else if (r < 0.7) type = EnemyType.DRONE;
          else if (r < 0.8) type = EnemyType.SHIELDED;
          else if (r < 0.9) type = EnemyType.ROBOT;
          else type = EnemyType.TANK;
        }

        enemiesRef.current.push(new Enemy(ex, ey, statsRef.current.level, currentStage, type));
      }
    }

    enemiesRef.current = enemiesRef.current.filter(e => {
      e.update(p.x, p.y, time, bulletsRef.current);
      
      if (Math.hypot(e.x - p.x, e.y - p.y) < e.radius + p.radius) {
        if (e.type === EnemyType.EXPLOSIVE) {
          statsRef.current.hp -= currentStage === StageType.DEEP_CITY ? 50 : 20;
          e.hp = 0; // Trigger death
          statsRef.current.shake = 20;
        } else if (Math.random() < ghostLevel * 0.05) {
           particlesRef.current.push(new Particle(p.x, p.y, '#888', 3));
        } else {
          if (p.shieldHp > 0) {
            p.shieldHp -= currentStage === StageType.DEEP_CITY ? 2 : 0.5;
            if (p.shieldHp < 0) p.shieldHp = 0;
          } else {
            statsRef.current.hp -= currentStage === StageType.DEEP_CITY ? 2 : 0.5;
          }
          setHp(Math.max(0, statsRef.current.hp));
          statsRef.current.shake = 5;
          if (statsRef.current.hp <= 0) setGameState(GameState.GAME_OVER);
        }
      }

      if (e.skills.includes('aura') && Math.hypot(e.x - p.x, e.y - p.y) < e.radius + p.radius + 20) {
        if (p.shieldHp > 0) p.shieldHp -= 0.1;
        else statsRef.current.hp -= 0.1;
        setHp(Math.max(0, statsRef.current.hp));
      }
      if (e.skills.includes('orbit')) {
        const orbitAngle = time / 400;
        const bx = e.x + Math.cos(orbitAngle) * (e.radius + 15);
        const by = e.y + Math.sin(orbitAngle) * (e.radius + 15);
        if (Math.hypot(bx - p.x, by - p.y) < p.radius + 4) {
          if (p.shieldHp > 0) p.shieldHp -= 0.5;
          else statsRef.current.hp -= 0.5;
          setHp(Math.max(0, statsRef.current.hp));
        }
      }

      if (e.hp <= 0) {
        const xpVal = e.type === EnemyType.TANK || e.type === EnemyType.ROBOT ? 60 : (e.type === EnemyType.FAST || e.type === EnemyType.SWARM ? 15 : 20);
        gemsRef.current.push(new Gem(e.x, e.y, xpVal));
        
        // Item Drop Logic
        let itemDropChance = 0.01; 
        if (currentStage === StageType.DEEP_CITY) itemDropChance = 0.1; // 10% in Deep City
        else if (currentStage === StageType.CITY) itemDropChance = 0.03; // 3% in City

        if (Math.random() < itemDropChance) {
          gemsRef.current.push(new Gem(e.x, e.y, 0, 'item'));
        }

        statsRef.current.score += e.type === EnemyType.TANK || e.type === EnemyType.ROBOT ? 50 : 10;
        setScore(statsRef.current.score);
        
        // Explosion on death for explosive type
        if (e.type === EnemyType.EXPLOSIVE) {
          for (let i = 0; i < 10; i++) particlesRef.current.push(new Particle(e.x, e.y, '#ff4400', 5));
        }
        
        // Life Steal
        if (lifeStealLevel > 0 && Math.random() < lifeStealLevel * 0.02) {
          statsRef.current.hp = Math.min(100, statsRef.current.hp + 2);
          setHp(statsRef.current.hp);
          particlesRef.current.push(new Particle(p.x, p.y, '#0f0', 3));
        }

        // Nuclear Strike
        if (nukeLevel > 0) {
          p.nukeKills++;
          if (p.nukeKills >= (50 - nukeLevel * 10)) {
            p.nukeKills = 0;
            statsRef.current.shake = 30;
            enemiesRef.current.forEach(other => {
              other.hp -= 50;
            });
            // Visual nuke effect
            for (let i = 0; i < 50; i++) {
              particlesRef.current.push(new Particle(p.x + (Math.random()-0.5)*1000, p.y + (Math.random()-0.5)*1000, '#ff0', 10));
            }
          }
        }

        return false;
      }
      // Cleanup far away enemies
      return Math.hypot(e.x - p.x, e.y - p.y) < 1500;
    });

    // 5. Update Bosses
    bossesRef.current.forEach(boss => {
      boss.update(p.x, p.y, time, bulletsRef.current, particlesRef.current, enemiesRef.current);
      boss.draw(ctx);

      if (Math.hypot(boss.x - p.x, boss.y - p.y) < boss.radius + p.radius) {
        statsRef.current.hp -= currentStage === StageType.CITY ? 2 : 1;
        setHp(Math.max(0, statsRef.current.hp));
        statsRef.current.shake = 15;
        if (statsRef.current.hp <= 0) setGameState(GameState.GAME_OVER);
      }
    });

    bossesRef.current = bossesRef.current.filter(boss => {
      if (boss.hp <= 0) {
        for (let i = 0; i < 40; i++) particlesRef.current.push(new Particle(boss.x, boss.y, boss.color, 8));
        for (let i = 0; i < 15; i++) gemsRef.current.push(new Gem(boss.x + (Math.random()-0.5)*150, boss.y + (Math.random()-0.5)*150, 200));
        
        // Boss guaranteed item drop
        gemsRef.current.push(new Gem(boss.x, boss.y, 0, 'item'));

        statsRef.current.score += 5000;
        setScore(statsRef.current.score);
        statsRef.current.bossDefeated = true;
        
        return false;
      }
      return true;
    });

    if (statsRef.current.bossDefeated && bossesRef.current.length === 0) {
      // Clear stage on boss defeat
      setGameState(GameState.CLEAR);
    }

    // 6. Update Gems
    const magnetRange = 150 + magnetLevel * 60;
    
    gemsRef.current = gemsRef.current.filter(g => {
      const dist = Math.hypot(g.x - p.x, g.y - p.y);
      if (dist < magnetRange) {
        const angle = Math.atan2(p.y - g.y, p.x - g.x);
        const pull = (magnetRange - dist) / 10 + 2;
        g.x += Math.cos(angle) * pull;
        g.y += Math.sin(angle) * pull;
      }
      if (dist < p.radius + 5) {
        if (g.type === 'item') {
          const newItem = generateEquipment(currentStage);
          setInventory(prev => [...prev, newItem]);
          // Visual feedback
          for (let i = 0; i < 10; i++) particlesRef.current.push(new Particle(g.x, g.y, '#00ffff', 4));
        } else {
          statsRef.current.xp += g.xp;
          setXp(statsRef.current.xp);
          
          // Haste activation
          p.hasteTimer = 2000; // 2 seconds of speed boost

          if (statsRef.current.xp >= statsRef.current.nextXp) {
            statsRef.current.xp -= statsRef.current.nextXp;
            statsRef.current.level += 1;
            statsRef.current.nextXp = Math.floor(statsRef.current.nextXp * 1.1) + 40;
            setLevel(statsRef.current.level);
            
            const available = upgrades.filter(u => u.level < u.maxLevel);
            const selected = [...available].sort(() => Math.random() - 0.5).slice(0, 3);
            setCurrentUpgradeOptions(selected);
            
            setGameState(GameState.UPGRADE);
          }
        }
        return false;
      }
      return dist < 2000;
    });
    }

    // --- Rendering ---
    // Removed redundant clearRect that was causing edge artifacts
    
    ctx.save();
    ctx.translate(-cameraRef.current.x, -cameraRef.current.y);

    // Infinite Grid Background
    const gridSize = 100;
    const startX = Math.floor(cameraRef.current.x / gridSize) * gridSize;
    const startY = Math.floor(cameraRef.current.y / gridSize) * gridSize;
    
    ctx.strokeStyle = currentStage === StageType.FOREST ? 'rgba(34, 139, 34, 0.1)' : 'rgba(0, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    for (let x = startX; x < startX + canvas.width + gridSize; x += gridSize) {
      ctx.beginPath(); ctx.moveTo(x, cameraRef.current.y); ctx.lineTo(x, cameraRef.current.y + canvas.height); ctx.stroke();
    }
    for (let y = startY; y < startY + canvas.height + gridSize; y += gridSize) {
      ctx.beginPath(); ctx.moveTo(cameraRef.current.x, y); ctx.lineTo(cameraRef.current.x + canvas.width, y); ctx.stroke();
    }

    // Draw Time Warp Effect
    if (p.timeWarpActive > 0) {
      ctx.fillStyle = 'rgba(0, 255, 255, 0.1)';
      ctx.fillRect(cameraRef.current.x, cameraRef.current.y, canvas.width, canvas.height);
      ctx.strokeStyle = '#00ffff';
      ctx.lineWidth = 10;
      ctx.strokeRect(cameraRef.current.x, cameraRef.current.y, canvas.width, canvas.height);
    }

    // Draw Entities
    bulletsRef.current.forEach(b => b.draw(ctx));
    enemiesRef.current.forEach(e => e.draw(ctx));
    gemsRef.current.forEach(g => g.draw(ctx));
    bossesRef.current.forEach(boss => boss.draw(ctx));
    particlesRef.current.forEach(part => part.draw(ctx));

    // 7. Orbit Blades
    if (orbitLevel > 0) {
      const count = orbitLevel * 2;
      const radius = 100;
      const speed = time / 400;
      for (let i = 0; i < count; i++) {
        const angle = speed + (i * Math.PI * 2) / count;
        const bx = p.x + Math.cos(angle) * radius;
        const by = p.y + Math.sin(angle) * radius;
        
        ctx.fillStyle = '#ff00ff';
        ctx.shadowBlur = 15; ctx.shadowColor = '#ff00ff';
        ctx.beginPath(); ctx.arc(bx, by, 8, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;

        enemiesRef.current.forEach(e => {
          if (Math.hypot(bx - e.x, by - e.y) < e.radius + 8) {
            e.hp -= 0.2;
            particlesRef.current.push(new Particle(bx, by, '#ff00ff', 1));
          }
        });
        bossesRef.current.forEach(boss => {
          if (Math.hypot(bx - boss.x, by - boss.y) < boss.radius + 8) {
            boss.hp -= 0.1;
          }
        });
      }
    }

    // 8. Particles
    particlesRef.current = particlesRef.current.filter(part => {
      part.update();
      part.draw(ctx);
      return part.life > 0;
    });

    // 9. Draw Player
    ctx.shadowBlur = 25; ctx.shadowColor = '#00ffff';
    ctx.fillStyle = '#00ffff';
    ctx.beginPath(); ctx.roundRect(p.x - p.radius, p.y - p.radius, p.radius * 2, p.radius * 2, 8); ctx.fill();
    
    // Draw Shield
    if (p.shieldHp > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius + 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.fill();
    }

    // Draw Drone
    if (droneLevel > 0) {
      const droneAngle = time / 500;
      const dx = p.x + Math.cos(droneAngle) * 50;
      const dy = p.y + Math.sin(droneAngle) * 50;
      ctx.fillStyle = '#fff';
      ctx.shadowBlur = 10; ctx.shadowColor = '#fff';
      ctx.beginPath(); ctx.arc(dx, dy, 6, 0, Math.PI * 2); ctx.fill();
    }
    
    // Draw Hand Pointer
    if (isHandControl && handPosRef.current) {
      const hx = handPosRef.current.x + cameraRef.current.x;
      const hy = handPosRef.current.y + cameraRef.current.y;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hx, hy, 15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(hx - 10, hy); ctx.lineTo(hx + 10, hy);
      ctx.moveTo(hx, hy - 10); ctx.lineTo(hx, hy + 10);
      ctx.stroke();
    }

    // Draw Opponent
    if (gameState === GameState.PVP_PLAYING && pvpOpponentRef.current) {
      const opp = pvpOpponentRef.current;
      ctx.shadowBlur = 25; ctx.shadowColor = '#ff0000';
      ctx.fillStyle = '#ff0000';
      ctx.beginPath(); ctx.roundRect(opp.x - p.radius, opp.y - p.radius, p.radius * 2, p.radius * 2, 8); ctx.fill();
      
      // Draw Opponent HP Bar
      const maxOppHp = opp.maxHp || 100;
      ctx.fillStyle = '#333';
      ctx.fillRect(opp.x - 20, opp.y - 35, 40, 6);
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(opp.x - 20, opp.y - 35, (opp.hp / maxOppHp) * 40, 6);
      
      // Draw Opponent Name
      ctx.fillStyle = '#fff';
      ctx.font = '10px "JetBrains Mono"';
      ctx.textAlign = 'center';
      ctx.fillText(opp.username || 'Opponent', opp.x, opp.y - 40);
    }

    // Multiplayer Raid Sync
    if (activeRaid && activeRaid.status === 'active') {
      updateRaidPosition(p.x, p.y, hp);
      
      // Sync Boss HP from Firestore
      if (bossesRef.current.length > 0) {
        if (myGuild?.leaderId !== user?.uid) {
          // If I am not the leader, I sync boss HP from Firestore
          bossesRef.current[0].hp = activeRaid.bossHp;
          if (bossesRef.current[0].hp <= 0) {
            setGameState(GameState.VICTORY);
          }
        }
      }
    }

    // Draw other players in Raid
    if (activeRaid && activeRaid.status === 'active') {
      Object.entries(activeRaid.players).forEach(([uid, pData]) => {
        const player = pData as any;
        if (uid !== user?.uid) {
          const screenX = player.x - cameraRef.current.x;
          const screenY = player.y - cameraRef.current.y;
          
          ctx.fillStyle = '#00ff00'; // Other players are green
          ctx.beginPath();
          ctx.arc(screenX, screenY, 20, 0, Math.PI * 2);
          ctx.fill();
          
          // Draw username
          ctx.fillStyle = 'white';
          ctx.font = '10px Arial';
          ctx.textAlign = 'center';
          ctx.fillText(player.username, screenX, screenY - 30);
          
          // Draw HP bar
          ctx.fillStyle = 'red';
          ctx.fillRect(screenX - 20, screenY - 25, 40, 4);
          ctx.fillStyle = 'green';
          ctx.fillRect(screenX - 20, screenY - 25, (player.hp / 100) * 40, 4);
        }
      });
    }

    ctx.restore();
    gameLoopRef.current = requestAnimationFrame(updateGame);
  }, [gameState, upgrades, equipped, isHandControl, hp, activeRaid, myGuild, user]);

  useEffect(() => {
    gameLoopRef.current = requestAnimationFrame(updateGame);
    return () => cancelAnimationFrame(gameLoopRef.current);
  }, [updateGame]);

  // --- Actions ---

  const startPvPMatchmaking = async () => {
    if (!user || !userProfile) return;
    
    if (!isRedisConfigured()) {
      setSystemMessage('Redis is not configured. (1v1 matchmaking requires Redis)');
      setTimeout(() => setSystemMessage(null), 3000);
      return;
    }

    setGameState(GameState.MATCHMAKING);
    
    const weaponStats = equipped[EquipmentType.WEAPON]?.stats || { damage: 1, fireRate: 500 };
    const armorStats = equipped[EquipmentType.ARMOR]?.stats || { hp: 0 };
    const accStats = equipped[EquipmentType.ACCESSORY]?.stats || { damage: 0, critChance: 0 };
    const armorHp = equipped[EquipmentType.ARMOR] ? (armorStats.hp || 0) + (equipped[EquipmentType.ARMOR].enhanceLevel * 5) : 0;
    const baseHp = 100 + (upgrades.find(u => u.id === 'maxHp')?.level || 0) * 20 + armorHp;
    
    const weaponDamage = (weaponStats.damage || 1) + (equipped[EquipmentType.WEAPON]?.enhanceLevel || 0) * 0.5;
    const accDamage = (accStats.damage || 0) + (equipped[EquipmentType.ACCESSORY]?.enhanceLevel || 0) * 0.2;

    const dmgLevel = upgrades.find(u => u.id === 'dmg')?.level || 0;
    const rateLevel = upgrades.find(u => u.id === 'rate')?.level || 0;
    const critLevel = upgrades.find(u => u.id === 'crit')?.level || 0;
    const multishotLevel = upgrades.find(u => u.id === 'multishot')?.level || 0;
    const pierceLevel = upgrades.find(u => u.id === 'pierce')?.level || 0;

    const myData = {
      uid: user.uid,
      username: userProfile.username,
      x: 0, y: 0, hp: baseHp, maxHp: baseHp,
      weaponDamage: weaponDamage,
      weaponFireRate: weaponStats.fireRate,
      accDamage: accDamage,
      accCritChance: accStats.critChance,
      dmgLevel, rateLevel, critLevel, multishotLevel, pierceLevel
    };

    pvpPlayerDataRef.current = myData;

    try {
      // 1. Add self to matchmaking queue in Redis
      await fetch('/api/matchmaking/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerData: myData })
      });

      // 2. Start polling for a match
      let attempts = 0;
      const maxAttempts = 60; // 60 seconds
      
      const pollMatch = async () => {
        if (gameStateRef.current !== GameState.MATCHMAKING) return;

        try {
          if (attempts >= maxAttempts) {
            await fetch('/api/matchmaking/leave', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ uid: user.uid, playerData: myData })
            }).catch(() => {});
            setGameState(GameState.HOME);
            setSystemMessage('No opponent found in matchmaking queue.');
            setTimeout(() => setSystemMessage(null), 3000);
            return;
          }

          const res = await fetch(`/api/matchmaking/status?uid=${user.uid}`);
          const data = await res.json();

          if (data.status === 'matched' && data.matchId) {
            // Found a match!
            setPvPMatchId(data.matchId);
            pvpMatchIdRef.current = data.matchId;
            
            // Join real-time room
            socketRef.current?.emit('pvp:join', { matchId: data.matchId, uid: user.uid });
            
            // Determine role based on who is player1 vs player2 in the match data
            const isPlayer1 = data.match.player1.uid === user.uid;
            pvpRoleRef.current = isPlayer1 ? 'player1' : 'player2';
            
            const opponentData = isPlayer1 ? data.match.player2 : data.match.player1;
            setPvPOpponent(opponentData);
            pvpOpponentRef.current = opponentData;

            // CRITICAL: Both players attempt to create/ensure the Firestore document exists
            try {
              await setDoc(doc(db, 'pvpMatches', data.matchId), {
                id: data.matchId,
                player1: data.match.player1,
                player2: data.match.player2,
                status: 'playing',
                createdAt: serverTimestamp()
              }, { merge: true });
            } catch (err) {
              console.error("Failed to ensure Firestore match doc", err);
            }
            
            // Initialize game state
            const baseHp = 100 + (equipped.ARMOR?.stats.hp || 0);
            statsRef.current = { score: 0, level: 1, xp: 0, hp: baseHp, nextXp: 80, shake: 0, lastBossLevel: 0, bossDefeated: false };
            setHp(baseHp);
            playerRef.current.x = isPlayer1 ? -200 : 200;
            playerRef.current.y = isPlayer1 ? -200 : 200;
            pvpOpponentRef.current.x = isPlayer1 ? 200 : -200;
            pvpOpponentRef.current.y = isPlayer1 ? 200 : -200;
            
            enemiesRef.current = [];
            bossesRef.current = [];
            bulletsRef.current = [];
            gemsRef.current = [];
            particlesRef.current = [];
            
            setGameState(GameState.PVP_PLAYING);
          } else {
            // Keep polling
            attempts++;
            pvpTimeoutRef.current = setTimeout(pollMatch, 1000);
          }
        } catch (e) {
          console.error("Polling error:", e);
          attempts++;
          pvpTimeoutRef.current = setTimeout(pollMatch, 1000);
        }
      };

      pollMatch();

    } catch (e) {
      console.error("Matchmaking error:", e);
      setGameState(GameState.HOME);
      setSystemMessage('An error occurred during matchmaking.');
      setTimeout(() => setSystemMessage(null), 3000);
    }
  };

  const startGame = (stage: StageType) => {
    setCurrentStage(stage);
    setGameTime(0);
    const armorStats = equipped[EquipmentType.ARMOR]?.stats || { hp: 0 };
    const baseHp = 100 + (armorStats.hp || 0);
    statsRef.current = { score: 0, level: 1, xp: 0, hp: baseHp, nextXp: 80, shake: 0, lastBossLevel: 0, bossDefeated: false };
    setScore(0); setLevel(1); setXp(0); setHp(baseHp);
    setUpgrades(prev => prev.map(u => ({ ...u, level: 0 })));
    enemiesRef.current = []; bulletsRef.current = []; gemsRef.current = []; particlesRef.current = [];
    bossesRef.current = [];
    setGameState(GameState.PLAYING);

    // Spawn Stage 1 and 2 bosses at the start of Stage 3
    if (stage === StageType.DEEP_CITY) {
      // We'll spawn them as special enemies with boss-like stats
      const boss1 = new Enemy(300, 300, 1, StageType.FOREST, EnemyType.TANK);
      boss1.hp = 500; boss1.radius = 40; boss1.color = '#ff00ff';
      
      const boss2 = new Enemy(-300, -300, 1, StageType.CITY, EnemyType.ROBOT);
      boss2.hp = 1000; boss2.radius = 50; boss2.color = '#00ffff';
      
      enemiesRef.current.push(boss1, boss2);
    }
  };

  const applyUpgrade = (id: string) => {
    setUpgrades(prev => prev.map(u => u.id === id ? { ...u, level: u.level + 1 } : u));
    setGameState(GameState.PLAYING);
  };

  const handleEnhance = () => {
    if (!enhanceBase || enhanceMaterials.length === 0) return;
    
    const addedLevels = enhanceMaterials.length;
    const newLevel = Math.min(5, enhanceBase.enhanceLevel + addedLevels);
    
    const updatedStats = { ...enhanceBase.stats };
    Object.keys(updatedStats).forEach(key => {
      const k = key as keyof typeof updatedStats;
      const val = updatedStats[k];
      if (typeof val === 'number') {
        if (k === 'fireRate') {
          updatedStats[k] = Number((val * Math.pow(0.95, addedLevels)).toFixed(2));
        } else {
          updatedStats[k] = Number((val * Math.pow(1.1, addedLevels)).toFixed(2));
        }
      }
    });

    const updatedItem = { ...enhanceBase, enhanceLevel: newLevel, stats: updatedStats };
    
    setInventory(prev => {
      const materialIds = enhanceMaterials.map(m => m.id);
      return prev.filter(item => !materialIds.includes(item.id))
                 .map(item => item.id === enhanceBase.id ? updatedItem : item);
    });
    
    if (equipped[enhanceBase.type]?.id === enhanceBase.id) {
      setEquipped(prev => ({ ...prev, [enhanceBase.type]: updatedItem }));
    }
    
    setEnhanceBase(null);
    setEnhanceMaterials([]);
  };

  const generateEquipment = (stage: StageType, forcedRarity?: Rarity) => {
    const template = ALL_EQUIPMENT_TEMPLATES[Math.floor(Math.random() * ALL_EQUIPMENT_TEMPLATES.length)];
    const r = Math.random();
    let rarity = Rarity.COMMON;
    
    if (forcedRarity !== undefined) {
      rarity = forcedRarity;
    } else {
      if (stage === StageType.DEEP_CITY) {
        if (r < 0.01) rarity = Rarity.GENESIS;
        else if (r < 0.05) rarity = Rarity.MYTHIC;
        else if (r < 0.15) rarity = Rarity.LEGENDARY;
        else if (r < 0.30) rarity = Rarity.EPIC;
        else if (r < 0.50) rarity = Rarity.RARE;
        else if (r < 0.75) rarity = Rarity.UNCOMMON;
      } else if (stage === StageType.CITY) {
        if (r < 0.002) rarity = Rarity.GENESIS;
        else if (r < 0.01) rarity = Rarity.MYTHIC;
        else if (r < 0.05) rarity = Rarity.LEGENDARY;
        else if (r < 0.15) rarity = Rarity.EPIC;
        else if (r < 0.35) rarity = Rarity.RARE;
        else if (r < 0.65) rarity = Rarity.UNCOMMON;
      } else {
        if (r < 0.001) rarity = Rarity.GENESIS;
        else if (r < 0.005) rarity = Rarity.MYTHIC;
        else if (r < 0.02) rarity = Rarity.LEGENDARY;
        else if (r < 0.08) rarity = Rarity.EPIC;
        else if (r < 0.20) rarity = Rarity.RARE;
        else if (r < 0.45) rarity = Rarity.UNCOMMON;
      }
    }

    let statMultiplier = 1.0;
    if (rarity === Rarity.UNCOMMON) statMultiplier = 1.2;
    if (rarity === Rarity.RARE) statMultiplier = 1.5;
    if (rarity === Rarity.EPIC) statMultiplier = 2.0;
    if (rarity === Rarity.LEGENDARY) statMultiplier = 3.0;
    if (rarity === Rarity.MYTHIC) statMultiplier = 12.0;
    if (rarity === Rarity.GENESIS) statMultiplier = 96.0;
    if (rarity === Rarity.ULTIMATE) statMultiplier = 288.0;
    if (rarity === Rarity.ULTIMATE_RARE) statMultiplier = 864.0;

    const newItem: Equipment = {
      ...template,
      id: template.baseId + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      rarity,
      enhanceLevel: 0,
      stats: Object.fromEntries(
        Object.entries(template.stats).map(([k, v]) => {
          let newVal = typeof v === 'number' ? v * statMultiplier : v;
          if (rarity === Rarity.MYTHIC) {
            if (k === 'speed') newVal = (typeof v === 'number' ? v : 0) + 2;
            if (k === 'fireRate' && template.type === EquipmentType.WEAPON) newVal = 40;
          }
          if (rarity === Rarity.GENESIS) {
            if (k === 'speed') newVal = (typeof v === 'number' ? v : 0) + 5;
            if (k === 'fireRate' && template.type === EquipmentType.WEAPON) newVal = 20;
          }
          if (rarity === Rarity.ULTIMATE) {
            if (k === 'speed') newVal = (typeof v === 'number' ? v : 0) + 10;
            if (k === 'fireRate' && template.type === EquipmentType.WEAPON) newVal = 10;
          }
          if (rarity === Rarity.ULTIMATE_RARE) {
            if (k === 'speed') newVal = (typeof v === 'number' ? v : 0) + 20;
            if (k === 'fireRate' && template.type === EquipmentType.WEAPON) newVal = 5;
          }
          return [k, typeof newVal === 'number' ? Number(newVal.toFixed(2)) : newVal];
        })
      )
    };
    return newItem;
  };

  const handleSynthesis = () => {
    if (!synthesisBase || !synthesisMaterial) return;
    
    if (synthesisBase.baseId !== synthesisMaterial.baseId || synthesisBase.rarity !== synthesisMaterial.rarity) {
      return;
    }

    const nextRarity = (synthesisBase.rarity + 1) as Rarity;
    if (nextRarity > Rarity.ULTIMATE_RARE) return;

    let statMultiplier = 1.5;
    if (nextRarity === Rarity.MYTHIC) statMultiplier = 4.0;
    if (nextRarity === Rarity.GENESIS) statMultiplier = 8.0;
    if (nextRarity === Rarity.ULTIMATE) statMultiplier = 3.0;
    if (nextRarity === Rarity.ULTIMATE_RARE) statMultiplier = 3.0;

    const updatedItem: Equipment = {
      ...synthesisBase,
      id: synthesisBase.baseId + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      rarity: nextRarity,
      enhanceLevel: 0,
      stats: Object.fromEntries(
        Object.entries(synthesisBase.stats).map(([k, v]) => {
          let newVal = typeof v === 'number' ? v * statMultiplier : v;
          if (nextRarity === Rarity.MYTHIC) {
            if (k === 'speed') newVal = (typeof v === 'number' ? v : 0) + 2;
            if (k === 'fireRate' && synthesisBase.type === EquipmentType.WEAPON) newVal = 40;
          }
          if (nextRarity === Rarity.GENESIS) {
            if (k === 'speed') newVal = (typeof v === 'number' ? v : 0) + 5;
            if (k === 'fireRate' && synthesisBase.type === EquipmentType.WEAPON) newVal = 20;
          }
          if (nextRarity === Rarity.ULTIMATE) {
            if (k === 'speed') newVal = (typeof v === 'number' ? v : 0) + 10;
            if (k === 'fireRate' && synthesisBase.type === EquipmentType.WEAPON) newVal = 10;
          }
          if (nextRarity === Rarity.ULTIMATE_RARE) {
            if (k === 'speed') newVal = (typeof v === 'number' ? v : 0) + 20;
            if (k === 'fireRate' && synthesisBase.type === EquipmentType.WEAPON) newVal = 5;
          }
          return [k, typeof newVal === 'number' ? Number(newVal.toFixed(2)) : newVal];
        })
      )
    };

    setInventory(prev => {
      return prev.filter(item => item.id !== synthesisBase.id && item.id !== synthesisMaterial.id)
                 .concat(updatedItem);
    });

    if (equipped[synthesisBase.type]?.id === synthesisBase.id) {
      setEquipped(prev => {
        const next = { ...prev };
        delete next[synthesisBase.type];
        return next;
      });
    }

    setSynthesisBase(null);
    setSynthesisMaterial(null);
  };

  if (loading && !localUser) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-cyan-400 animate-pulse text-2xl font-black tracking-widest">LOADING SYSTEM...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center p-4 font-sans">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md bg-zinc-900/80 border border-white/10 p-8 rounded-3xl backdrop-blur-xl shadow-2xl"
        >
          <div className="flex justify-center mb-8">
            <div className="w-16 h-16 bg-cyan-500 rounded-2xl flex items-center justify-center shadow-[0_0_20px_rgba(6,182,212,0.5)]">
              <Zap className="text-black" size={32} />
            </div>
          </div>
          <h1 className="text-3xl font-black text-white text-center mb-2 tracking-tighter uppercase">Neon Striker</h1>
          <p className="text-zinc-500 text-center mb-8 text-sm">{isLoginMode ? 'Enter your credentials to sync.' : 'Create a new pilot identity.'}</p>
          
          <form onSubmit={handleAuth} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-zinc-500 uppercase mb-1 ml-1">Pilot ID</label>
              <input 
                type="text" 
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="Enter username"
                className="w-full bg-black/50 border border-white/10 rounded-xl px-4 py-3 text-white focus:border-cyan-500 outline-none transition-all"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-500 uppercase mb-1 ml-1">Access Key</label>
              <input 
                type="password" 
                value={loginPw}
                onChange={(e) => setLoginPw(e.target.value)}
                placeholder="Enter password"
                className="w-full bg-black/50 border border-white/10 rounded-xl px-4 py-3 text-white focus:border-cyan-500 outline-none transition-all"
                required
              />
            </div>
            
            {authError && (
              <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs p-3 rounded-xl">
                {authError}
              </div>
            )}

            <button 
              type="submit"
              className="w-full bg-cyan-500 text-black font-black py-4 rounded-xl shadow-[0_0_15px_rgba(6,182,212,0.3)] hover:bg-cyan-400 transition-all active:scale-95 uppercase tracking-widest"
            >
              {isLoginMode ? 'Initialize Session' : 'Register Identity'}
            </button>
          </form>

          <div className="mt-4 flex items-center gap-4">
            <div className="h-[1px] flex-1 bg-white/10"></div>
            <span className="text-[10px] text-zinc-600 uppercase font-bold">OR</span>
            <div className="h-[1px] flex-1 bg-white/10"></div>
          </div>

          <button 
            onClick={handleGoogleLogin}
            className="w-full mt-4 bg-white text-black font-black py-3 rounded-xl flex items-center justify-center gap-2 hover:bg-zinc-200 transition-all active:scale-95 uppercase text-xs tracking-wider"
          >
            <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-4 h-4" alt="Google" />
            Sign in with Google
          </button>

          <div className="mt-6 text-center">
            <button 
              onClick={() => setIsLoginMode(!isLoginMode)}
              className="text-zinc-500 text-xs hover:text-cyan-400 transition-colors"
            >
              {isLoginMode ? "Don't have an ID? Register here" : "Already registered? Login here"}
            </button>
          </div>
        </motion.div>
      </div>
    );
  }


  return (
    <div className="relative w-full h-screen bg-[#0a0a0a] overflow-hidden font-sans text-white">
      {/* Game Canvas */}
      <canvas
        ref={canvasRef}
        width={window.innerWidth}
        height={window.innerHeight}
        className="absolute top-0 left-0 w-full h-full z-10"
      />

      {/* HUD */}
      <div className="absolute top-0 left-0 w-full p-6 flex flex-col gap-4 z-20 pointer-events-none">
        <div className="flex justify-between items-center">
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <div className="flex items-center gap-2 bg-black/40 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10">
                <Trophy className="text-yellow-400 w-5 h-5" />
                <span className="text-xl font-black tracking-tighter">{score}</span>
              </div>
              <div className="flex items-center gap-2 bg-black/40 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10">
                <ChevronUp className="text-cyan-400 w-5 h-5" />
                <span className="text-sm font-bold">LV. {level}</span>
              </div>
              <div className="flex items-center gap-2 bg-black/40 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10">
                <Timer className="text-white w-5 h-5" />
                <span className="text-xl font-black tracking-tighter">
                  {Math.floor(gameTime / 60)}:{(Math.floor(gameTime % 60)).toString().padStart(2, '0')}
                </span>
              </div>
            </div>
            
            {/* Control Toggle */}
            <button 
              onClick={() => setIsHandControl(!isHandControl)}
              className="pointer-events-auto flex items-center gap-2 bg-black/60 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10 hover:bg-white/10 transition-colors"
            >
              {isHandControl ? <Hand className="text-cyan-400 w-4 h-4" /> : <Keyboard className="text-gray-400 w-4 h-4" />}
              <span className="text-[10px] font-bold uppercase tracking-wider">
                {isHandControl ? 'Hand Control ON' : 'Keyboard Only'}
              </span>
              {isHandControl && !isCameraReady && (
                <div className="w-2 h-2 bg-yellow-500 rounded-full animate-pulse" />
              )}
            </button>
            {isHandControl && !isCameraReady && (
              <div className="text-[10px] text-yellow-500 font-bold animate-pulse">
                Please grant camera permission!
              </div>
            )}
          </div>

          <div className="flex flex-col items-end gap-2">
            <div className="flex items-center gap-4 bg-black/40 backdrop-blur-md p-4 rounded-2xl border border-white/10 w-64">
              <Heart className="text-red-500 w-6 h-6 shrink-0" />
              <div className="w-full h-3 bg-white/10 rounded-full overflow-hidden">
                <motion.div 
                  animate={{ width: `${hp}%` }}
                  className="h-full bg-gradient-to-r from-red-600 to-red-400"
                />
              </div>
            </div>
            {bossesRef.current.length > 0 && (
              <div className="w-64 bg-black/60 p-2 rounded-lg border border-white/20">
                <div className="text-[10px] font-bold uppercase tracking-widest mb-1 text-center">Boss Integrity</div>
                {bossesRef.current.map((boss, i) => (
                  <div key={i} className="h-1.5 bg-white/10 rounded-full overflow-hidden mb-1">
                    <motion.div 
                      animate={{ width: `${(boss.hp / boss.maxHp) * 100}%` }}
                      className="h-full bg-white shadow-[0_0_10px_#fff]"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* XP Bar */}
        <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
          <motion.div
            animate={{ width: `${(xp / statsRef.current.nextXp) * 100}%` }}
            className="h-full bg-cyan-400 shadow-[0_0_10px_#00ffff]"
          />
        </div>
      </div>

      {/* Controls Overlay — shown for 5 seconds at game start, click to skip */}
      <AnimatePresence>
        {(gameState === GameState.PLAYING || gameState === GameState.PVP_PLAYING) && gameTime < 5 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            onClick={() => setGameTime(5)}
            className="absolute bottom-8 left-1/2 -translate-x-1/2 z-30 flex items-center gap-4 bg-black/60 backdrop-blur-md px-6 py-3 rounded-2xl border border-white/10 cursor-pointer select-none"
          >
            <div className="flex flex-col items-center gap-1">
              <div className="flex gap-1">
                <kbd className="w-7 h-7 bg-white/10 border border-white/20 rounded text-xs font-bold flex items-center justify-center">W</kbd>
              </div>
              <div className="flex gap-1">
                <kbd className="w-7 h-7 bg-white/10 border border-white/20 rounded text-xs font-bold flex items-center justify-center">A</kbd>
                <kbd className="w-7 h-7 bg-white/10 border border-white/20 rounded text-xs font-bold flex items-center justify-center">S</kbd>
                <kbd className="w-7 h-7 bg-white/10 border border-white/20 rounded text-xs font-bold flex items-center justify-center">D</kbd>
              </div>
            </div>
            <span className="text-white/40 text-xs">or</span>
            <div className="flex flex-col items-center gap-1">
              <kbd className="w-7 h-7 bg-white/10 border border-white/20 rounded text-xs font-bold flex items-center justify-center">↑</kbd>
              <div className="flex gap-1">
                <kbd className="w-7 h-7 bg-white/10 border border-white/20 rounded text-xs font-bold flex items-center justify-center">←</kbd>
                <kbd className="w-7 h-7 bg-white/10 border border-white/20 rounded text-xs font-bold flex items-center justify-center">↓</kbd>
                <kbd className="w-7 h-7 bg-white/10 border border-white/20 rounded text-xs font-bold flex items-center justify-center">→</kbd>
              </div>
            </div>
            <span className="text-white/60 text-xs font-bold uppercase tracking-widest">Move</span>
            <div className="w-px h-8 bg-white/10" />
            <kbd className="px-2 h-7 bg-white/10 border border-white/20 rounded text-xs font-bold flex items-center justify-center">ESC</kbd>
            <span className="text-white/60 text-xs font-bold uppercase tracking-widest">Menu</span>
            <div className="w-px h-8 bg-white/10" />
            <span className="text-white/30 text-[10px]">tap to dismiss</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Overlays */}
      {/* Chat System */}
      <AnimatePresence>
        {showChat && (
          <motion.div 
            initial={{ opacity: 0, x: 300 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 300 }}
            className="fixed right-4 bottom-24 w-80 h-[450px] bg-zinc-900/95 border border-white/10 rounded-3xl backdrop-blur-xl shadow-2xl z-[100] flex flex-col overflow-hidden"
          >
            <div className="p-4 border-b border-white/5 flex justify-between items-center bg-white/5">
              <div className="flex items-center gap-2">
                <MessageSquare size={16} className="text-cyan-400" />
                <span className="text-xs font-black uppercase tracking-widest">Global Comms</span>
              </div>
              <button onClick={() => setShowChat(false)} className="text-zinc-500 hover:text-white"><X size={16}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-hide">
              {chatMessages.map((msg) => (
                <div key={msg.id} className={`flex flex-col ${msg.senderUid === user.uid ? 'items-end' : 'items-start'}`}>
                  <div className="flex items-center gap-1 mb-1">
                    <span className="text-[10px] font-bold text-zinc-500 uppercase">{msg.senderName}</span>
                    {msg.senderName === 'ian' && <ShieldCheck size={10} className="text-cyan-400" />}
                  </div>
                  <div className={`px-3 py-2 rounded-2xl text-sm max-w-[90%] ${msg.senderUid === user.uid ? 'bg-cyan-500 text-black rounded-tr-none' : 'bg-zinc-800 text-white rounded-tl-none'}`}>
                    {msg.text}
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <form onSubmit={handleSendMessage} className="p-4 border-t border-white/5 bg-black/20">
              <div className="flex gap-2">
                <input 
                  type="text" 
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="Broadcast message..."
                  className="flex-1 bg-zinc-800 border border-white/5 rounded-xl px-3 py-2 text-xs outline-none focus:border-cyan-500 transition-all"
                />
                <button type="submit" className="w-10 h-10 bg-cyan-500 rounded-xl flex items-center justify-center text-black hover:bg-cyan-400 transition-all">
                  <Send size={16} />
                </button>
              </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* User Status Bar */}
      <div className="fixed top-4 right-4 z-[60] flex items-center gap-3">
        <button 
          onClick={() => {
            if (!isSupabaseConfigured()) {
              setSystemMessage('Supabase is not configured. (Guild features require Supabase)');
              setTimeout(() => setSystemMessage(null), 3000);
              return;
            }
            setShowGuildPanel(true);
          }}
          className="w-12 h-12 bg-zinc-900/80 border border-white/10 rounded-2xl flex items-center justify-center text-white hover:bg-cyan-500 hover:text-black transition-all shadow-xl"
          title="Guild"
        >
          <Users size={20} />
        </button>
        <button 
          onClick={() => setShowChat(!showChat)}
          className="w-12 h-12 bg-zinc-900/80 border border-white/10 rounded-2xl flex items-center justify-center text-white hover:bg-cyan-500 hover:text-black transition-all shadow-xl"
        >
          <MessageSquare size={20} />
        </button>
        <div className="bg-zinc-900/80 border border-white/10 rounded-2xl px-4 py-2 flex items-center gap-3 shadow-xl backdrop-blur-md">
          <div className="flex flex-col items-end">
            <div className="flex items-center gap-1">
              <span className="text-xs font-black uppercase tracking-tighter">{userProfile?.username || 'Pilot'}</span>
              {userProfile?.role === 'admin' && <ShieldCheck size={12} className="text-cyan-400" />}
            </div>
            <span className="text-[10px] text-zinc-500 uppercase font-bold">{userProfile?.role || 'User'}</span>
          </div>
          <div className="w-8 h-8 bg-zinc-800 rounded-xl flex items-center justify-center">
            <UserIcon size={16} className="text-zinc-400" />
          </div>
          <button 
            onClick={() => { if (localUser) { localStorage.removeItem('neon_local_user'); setLocalUser(null); setUserProfile(null); } else { signOut(auth); } }}
            className="text-zinc-500 hover:text-red-400 transition-colors"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>

      <AnimatePresence>
        {gameState === GameState.HOME && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#050505] p-8"
          >
            {userProfile?.role === 'admin' && (
              <button 
                onClick={() => setShowAdminPanel(true)}
                className="absolute top-8 right-8 bg-red-500/20 border border-red-500/50 p-3 rounded-2xl text-red-500 hover:bg-red-500/40 transition-all z-[60] flex items-center gap-2"
              >
                <ShieldCheck size={20} />
                <span className="text-xs font-black uppercase tracking-widest text-red-500">Admin Panel</span>
              </button>
            )}
            <motion.h1 
              initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
              className="text-7xl font-black italic uppercase tracking-tighter mb-8 text-white text-center"
            >
              NEON <span className="text-cyan-400">STRIKER</span>
            </motion.h1>

            <div className="flex gap-4 mb-12">
               <button 
                 onClick={() => setGameState(GameState.HOME)}
                 className="px-8 py-3 rounded-full font-black uppercase tracking-widest text-sm bg-cyan-500 text-black shadow-[0_0_20px_rgba(6,182,212,0.5)]"
               >
                 Stages
               </button>
               <button 
                 onClick={() => setGameState(GameState.EQUIPMENT)}
                 className="px-8 py-3 rounded-full font-black uppercase tracking-widest text-sm bg-white/5 text-white/40 hover:bg-white/10 hover:text-white transition-all"
               >
                 Equipment
               </button>
               <button 
                 onClick={startPvPMatchmaking}
                 className="px-8 py-3 rounded-full font-black uppercase tracking-widest text-sm bg-red-500 text-white shadow-[0_0_20px_rgba(239,68,68,0.5)] hover:bg-red-400 transition-all"
               >
                 1v1 PvP
               </button>
            </div>
            {systemMessage && (
              <div className="mb-8 px-6 py-3 bg-red-500/20 border border-red-500/50 text-red-400 rounded-full font-bold animate-pulse">
                {systemMessage}
              </div>
            )}
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-4xl">
              <motion.button
                whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
                onClick={() => startGame(StageType.FOREST)}
                className="group relative overflow-hidden rounded-3xl border-2 border-green-500/30 bg-green-500/5 p-8 text-left transition-all hover:border-green-500 hover:bg-green-500/10"
              >
                <div className="absolute top-0 right-0 p-6 opacity-10 group-hover:opacity-100 transition-opacity">
                  <Flame className="w-16 h-16 text-green-400" />
                </div>
                <h2 className="text-3xl font-bold mb-2">STAGE 1: FOREST</h2>
                <p className="text-green-400/70 text-sm leading-relaxed">Your first battle in a mysterious forest.<br/>Basic enemies — perfect for newcomers.</p>
                <div className="mt-6 flex gap-2">
                  <span className="px-3 py-1 bg-green-500/20 rounded-full text-[10px] font-bold text-green-400 uppercase">Difficulty: Easy</span>
                </div>
              </motion.button>

              <motion.button
                whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
                onClick={() => startGame(StageType.CITY)}
                className="group relative overflow-hidden rounded-3xl border-2 border-cyan-500/30 bg-cyan-500/5 p-8 text-left transition-all hover:border-cyan-500 hover:bg-cyan-500/10"
              >
                <div className="absolute top-0 right-0 p-6 opacity-10 group-hover:opacity-100 transition-opacity">
                  <Cpu className="w-16 h-16 text-cyan-400" />
                </div>
                <h2 className="text-3xl font-bold mb-2">STAGE 2: CITY</h2>
                <p className="text-cyan-400/70 text-sm leading-relaxed">A neon-lit futuristic city.<br/>Drones and robots will hunt you down.</p>
                <div className="mt-6 flex gap-2">
                  <span className="px-3 py-1 bg-cyan-500/20 rounded-full text-[10px] font-bold text-cyan-400 uppercase">Difficulty: Normal</span>
                  <span className="px-3 py-1 bg-red-500/20 rounded-full text-[10px] font-bold text-red-400 uppercase">New</span>
                </div>
              </motion.button>

              <motion.button
                whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
                onClick={() => startGame(StageType.STORY_2_1)}
                className="group relative overflow-hidden rounded-3xl border-2 border-purple-500/30 bg-purple-500/5 p-8 text-left transition-all hover:border-purple-500 hover:bg-purple-500/10"
              >
                <div className="absolute top-0 right-0 p-6 opacity-10 group-hover:opacity-100 transition-opacity">
                  <Ghost className="w-16 h-16 text-purple-400" />
                </div>
                <h2 className="text-3xl font-bold mb-2">STAGE 2-1: STORY</h2>
                <p className="text-purple-400/70 text-sm leading-relaxed">The road to the deep city.<br/>Powerful bosses appear one after another.</p>
                <div className="mt-6 flex gap-2">
                  <span className="px-3 py-1 bg-purple-500/20 rounded-full text-[10px] font-bold text-purple-400 uppercase">Difficulty: Hard</span>
                  <span className="px-3 py-1 bg-red-500/20 rounded-full text-[10px] font-bold text-red-400 uppercase">Boss Rush</span>
                </div>
              </motion.button>

              <motion.button
                whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
                onClick={() => startGame(StageType.DEEP_CITY)}
                className="group relative overflow-hidden rounded-3xl border-2 border-red-500/30 bg-red-500/5 p-8 text-left transition-all hover:border-red-500 hover:bg-red-500/10"
              >
                <div className="absolute top-0 right-0 p-6 opacity-10 group-hover:opacity-100 transition-opacity">
                  <Bomb className="w-16 h-16 text-red-400" />
                </div>
                <h2 className="text-3xl font-bold mb-2">STAGE 3: DEEP CITY</h2>
                <p className="text-red-400/70 text-sm leading-relaxed">The deepest part of the city. The final boss awaits.<br/>Greatly increased chance to obtain top-tier equipment.</p>
                <div className="mt-6 flex gap-2">
                  <span className="px-3 py-1 bg-red-600/40 rounded-full text-[10px] font-bold text-red-400 uppercase tracking-widest">Difficulty: EXTREME</span>
                  <span className="px-3 py-1 bg-yellow-500/20 rounded-full text-[10px] font-bold text-yellow-400 uppercase">High Drop Rate</span>
                </div>
              </motion.button>
            </div>

            <div className="mt-16 flex flex-col items-center gap-4">
              <button 
                onClick={() => setIsHandControl(!isHandControl)}
                className={`flex items-center gap-3 px-8 py-4 rounded-full border-2 transition-all font-bold uppercase tracking-widest text-sm ${isHandControl ? 'border-cyan-500 bg-cyan-500/20 text-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.3)]' : 'border-white/10 bg-white/5 text-white/40 hover:text-white hover:border-white/30'}`}
              >
                {isHandControl ? <Hand className="w-5 h-5" /> : <Keyboard className="w-5 h-5" />}
                {isHandControl ? 'Hand Control Active' : 'Keyboard Control'}
              </button>
              <p className="text-[10px] text-gray-600 uppercase tracking-widest">Select a stage to begin initialization</p>
            </div>
          </motion.div>
        )}

        {gameState === GameState.EQUIPMENT && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#050505] p-8"
          >
            <div className="flex flex-col w-full max-w-5xl h-full">
              <div className="flex justify-between items-center mb-12">
                <h1 className="text-5xl font-black italic uppercase tracking-tighter text-white">
                  ARMORY <span className="text-cyan-400">SYSTEM</span>
                </h1>
                <div className="flex gap-2 bg-white/5 p-1 rounded-full border border-white/10">
                  {(['inventory', 'enhance', 'synthesis'] as const).map(tab => (
                    <button
                      key={tab}
                      onClick={() => setEquipmentTab(tab)}
                      className={`px-6 py-2 rounded-full text-[10px] font-black uppercase tracking-widest transition-all ${equipmentTab === tab ? 'bg-cyan-500 text-black' : 'text-white/40 hover:text-white'}`}
                    >
                      {tab === 'inventory' ? 'Inventory' : tab === 'enhance' ? 'Enhancement' : 'Synthesis'}
                    </button>
                  ))}
                </div>
                <button 
                  onClick={() => setGameState(GameState.HOME)}
                  className="px-8 py-3 rounded-full font-black uppercase tracking-widest text-sm bg-white/5 text-white/40 hover:bg-white/10 hover:text-white transition-all"
                >
                  Back to Home
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 flex-1 overflow-hidden">
                {/* Equipped Section */}
                <div className="lg:col-span-1 space-y-6 overflow-y-auto pr-2 custom-scrollbar max-h-[70vh]">
                  <h2 className="text-xs font-bold text-gray-500 uppercase tracking-[0.3em] mb-4">Equipped Gear</h2>
                  {[EquipmentType.WEAPON, EquipmentType.ARMOR, EquipmentType.ACCESSORY].map(type => {
                    const item = equipped[type];
                    return (
                      <div 
                        key={type} 
                        className={`bg-white/5 rounded-3xl p-6 border relative overflow-hidden group transition-all ${item ? 'border-cyan-500/50 cursor-pointer hover:bg-white/10' : 'border-white/10'}`}
                        onClick={() => {
                          if (item) {
                            setEquipped(prev => {
                              const next = { ...prev };
                              delete next[type];
                              return next;
                            });
                          }
                        }}
                      >
                        <div className="flex justify-between items-start mb-4">
                          <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest">{EquipmentType[type]}</span>
                          {item && <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-1 rounded ${getRarityColor(item.rarity)}`}>{Rarity[item.rarity]}</span>}
                        </div>
                        {item ? (
                          <>
                            <div className="text-xl font-bold mb-1">{item.name} <span className="text-cyan-400">+{item.enhanceLevel}</span></div>
                            <div className="text-[10px] text-gray-400 mb-4">{item.description}</div>
                            <div className="grid grid-cols-2 gap-2">
                              {Object.entries(item.stats).map(([key, val]) => (
                                <div key={key} className="text-[10px] font-bold text-cyan-400 uppercase">
                                  {key}: {val}
                                </div>
                              ))}
                            </div>
                          </>
                        ) : (
                          <div className="h-24 flex items-center justify-center text-[10px] font-bold text-gray-600 uppercase tracking-widest italic">Empty Slot</div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Tab Content */}
                {equipmentTab === 'inventory' ? (
                  <div className="lg:col-span-2 flex flex-col overflow-hidden">
                    <h2 className="text-xs font-bold text-gray-500 uppercase tracking-[0.3em] mb-4">Storage ({inventory.length})</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 overflow-y-auto pr-4 custom-scrollbar max-h-[70vh]">
                      {inventory.map(item => {
                        const isEquipped = Object.values(equipped).some((e: any) => e?.id === item.id);
                        return (
                          <motion.div
                            layout
                            key={item.id}
                            whileHover={{ scale: 1.02 }}
                            onClick={() => {
                              if (isEquipped) {
                                setEquipped(prev => {
                                  const next = { ...prev };
                                  delete next[item.type];
                                  return next;
                                });
                              } else {
                                setEquipped(prev => ({ ...prev, [item.type]: item }));
                              }
                            }}
                            className={`bg-white/5 rounded-2xl p-4 border transition-all cursor-pointer relative overflow-hidden ${isEquipped ? 'border-cyan-500 bg-cyan-500/5' : 'border-white/10 hover:border-white/30 hover:bg-white/10'}`}
                          >
                            <div className="flex justify-between items-start mb-2">
                              <span className={`text-[8px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded ${getRarityColor(item.rarity)}`}>{Rarity[item.rarity]}</span>
                              {isEquipped && <span className="text-[8px] font-black text-cyan-400 uppercase tracking-widest">Equipped</span>}
                            </div>
                            <div className="text-sm font-bold mb-1">{item.name} <span className="text-cyan-400">+{item.enhanceLevel}</span></div>
                            <div className="text-[8px] text-gray-500 line-clamp-1 mb-2">{item.description}</div>
                            <div className="flex flex-wrap gap-1">
                              {Object.entries(item.stats).map(([key, val]) => (
                                <div key={key} className="text-[8px] font-bold text-cyan-400/60 uppercase">
                                  {key.charAt(0)}:{val}
                                </div>
                              ))}
                            </div>
                          </motion.div>
                        );
                      })}
                    </div>
                  </div>
                ) : equipmentTab === 'enhance' ? (
                  <div className="lg:col-span-2 flex flex-col gap-8">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      {/* Base Selection */}
                      <div className="bg-white/5 rounded-3xl p-8 border border-white/10">
                        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-6">Enhancement Base</h3>
                        {enhanceBase ? (
                          <div className="relative p-6 bg-cyan-500/10 border border-cyan-500/50 rounded-2xl">
                            <button onClick={() => setEnhanceBase(null)} className="absolute top-4 right-4 text-white/40 hover:text-white"><X size={16}/></button>
                            <div className="text-2xl font-bold mb-2">{enhanceBase.name} <span className="text-cyan-400">+{enhanceBase.enhanceLevel}</span></div>
                            <div className="text-sm text-gray-400 mb-4">{enhanceBase.description}</div>
                            {enhanceBase.enhanceLevel < 5 ? (
                              <div className="space-y-2">
                                <div className="text-cyan-400 font-bold animate-pulse">Next Level: +{enhanceBase.enhanceLevel + 1}</div>
                                {enhanceMaterials.length > 0 && (
                                  <div className="grid grid-cols-2 gap-2 mt-4 p-4 bg-black/40 rounded-xl border border-white/5">
                                    {Object.entries(enhanceBase.stats).map(([key, val]) => {
                                      if (typeof val !== 'number') return null;
                                      const added = enhanceMaterials.length;
                                      const nextVal = key === 'fireRate' 
                                        ? Number((val * Math.pow(0.95, added)).toFixed(2))
                                        : Number((val * Math.pow(1.1, added)).toFixed(2));
                                      return (
                                        <div key={key} className="flex flex-col">
                                          <span className="text-[8px] text-gray-500 uppercase">{key}</span>
                                          <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold">{val}</span>
                                            <span className="text-cyan-400">→</span>
                                            <span className="text-xs font-bold text-cyan-400">{nextVal}</span>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-yellow-500 font-bold">MAX LEVEL REACHED</div>
                            )}
                          </div>
                        ) : (
                          <div className="h-32 border-2 border-dashed border-white/10 rounded-2xl flex items-center justify-center text-gray-600 font-bold uppercase tracking-widest text-sm">Select an item from inventory</div>
                        )}
                        
                        <div className="mt-8">
                          <h4 className="text-[10px] font-bold text-gray-500 uppercase mb-4">Materials ({enhanceMaterials.length})</h4>
                          <div className="flex flex-wrap gap-2">
                            {enhanceMaterials.map(m => (
                              <div key={m.id} className="px-3 py-1 bg-white/10 rounded-full text-[10px] font-bold flex items-center gap-2">
                                {m.name}
                                <button onClick={() => setEnhanceMaterials(prev => prev.filter(x => x.id !== m.id))} className="text-red-500 hover:text-red-400"><X size={12}/></button>
                              </div>
                            ))}
                          </div>
                        </div>

                        <button
                          disabled={!enhanceBase || enhanceMaterials.length === 0 || enhanceBase.enhanceLevel >= 5}
                          onClick={handleEnhance}
                          className="w-full mt-8 py-4 bg-cyan-500 text-black font-black uppercase tracking-widest rounded-2xl disabled:opacity-20 disabled:grayscale transition-all hover:scale-[1.02]"
                        >
                          Enhance Gear
                        </button>
                      </div>

                      {/* Inventory for selection */}
                      <div className="bg-white/5 rounded-3xl p-8 border border-white/10 flex flex-col overflow-hidden max-h-[70vh]">
                        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-6">Select Items</h3>
                        <div className="grid grid-cols-2 gap-4 overflow-y-auto pr-2 custom-scrollbar">
                          {inventory.map(item => {
                            const isBase = enhanceBase?.id === item.id;
                            const isMaterial = enhanceMaterials.some(m => m.id === item.id);
                            return (
                              <div
                                key={item.id}
                                onClick={() => {
                                  if (isBase) {
                                    setEnhanceBase(null);
                                  } else if (isMaterial) {
                                    setEnhanceMaterials(prev => prev.filter(m => m.id !== item.id));
                                  } else {
                                    if (!enhanceBase) setEnhanceBase(item);
                                    else setEnhanceMaterials(prev => [...prev, item]);
                                  }
                                }}
                                className={`p-4 rounded-xl border transition-all cursor-pointer ${isBase ? 'bg-cyan-500/20 border-cyan-500' : isMaterial ? 'bg-red-500/20 border-red-500' : 'bg-white/5 border-white/10 hover:border-white/30'}`}
                              >
                                <div className="text-xs font-bold">{item.name} +{item.enhanceLevel}</div>
                                <div className={`text-[8px] font-black uppercase ${getRarityColor(item.rarity)}`}>{Rarity[item.rarity]}</div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="lg:col-span-2 flex flex-col gap-8">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      {/* Synthesis Area */}
                      <div className="bg-white/5 rounded-3xl p-8 border border-white/10">
                        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-6">Synthesis Chamber</h3>
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex-1 h-40 border-2 border-dashed border-white/10 rounded-2xl flex flex-col items-center justify-center p-4 text-center">
                            {synthesisBase ? (
                              <div className="relative w-full h-full flex flex-col items-center justify-center">
                                <button onClick={() => setSynthesisBase(null)} className="absolute top-0 right-0 text-white/40 hover:text-white"><X size={16}/></button>
                                <div className="text-sm font-bold">{synthesisBase.name}</div>
                                <div className={`text-[10px] font-black uppercase ${getRarityColor(synthesisBase.rarity)}`}>{Rarity[synthesisBase.rarity]}</div>
                                <div className="text-cyan-400 font-bold mt-2">+{synthesisBase.enhanceLevel}</div>
                              </div>
                            ) : (
                              <span className="text-[10px] text-gray-600 font-bold uppercase">Base (+10)</span>
                            )}
                          </div>
                          <div className="text-cyan-400"><Plus size={24}/></div>
                          <div className="flex-1 h-40 border-2 border-dashed border-white/10 rounded-2xl flex flex-col items-center justify-center p-4 text-center">
                            {synthesisMaterial ? (
                              <div className="relative w-full h-full flex flex-col items-center justify-center">
                                <button onClick={() => setSynthesisMaterial(null)} className="absolute top-0 right-0 text-white/40 hover:text-white"><X size={16}/></button>
                                <div className="text-sm font-bold">{synthesisMaterial.name}</div>
                                <div className={`text-[10px] font-black uppercase ${getRarityColor(synthesisMaterial.rarity)}`}>{Rarity[synthesisMaterial.rarity]}</div>
                                <div className="text-cyan-400 font-bold mt-2">+{synthesisMaterial.enhanceLevel}</div>
                              </div>
                            ) : (
                              <span className="text-[10px] text-gray-600 font-bold uppercase">Material (+10)</span>
                            )}
                          </div>
                        </div>

                        <div className="mt-8 p-6 bg-white/5 rounded-2xl border border-white/10 text-center">
                          <h4 className="text-[10px] font-bold text-gray-500 uppercase mb-2">Expected Result</h4>
                          {synthesisBase ? (
                            <div className="flex flex-col items-center">
                              <div className="text-xl font-bold text-white">{synthesisBase.name}</div>
                              <div className={`text-xs font-black uppercase ${getRarityColor(Math.min(Rarity.ULTIMATE_RARE, synthesisBase.rarity + 1))}`}>
                                {Rarity[Math.min(Rarity.ULTIMATE_RARE, synthesisBase.rarity + 1)]}
                              </div>
                              <div className="text-cyan-400 text-[10px] mt-2 italic">Stats will be significantly increased</div>
                            </div>
                          ) : (
                            <div className="text-gray-600 italic text-sm">Select items to see result</div>
                          )}
                        </div>

                        <button
                          disabled={!synthesisBase || !synthesisMaterial}
                          onClick={handleSynthesis}
                          className="w-full mt-8 py-4 bg-gradient-to-r from-purple-600 to-cyan-600 text-white font-black uppercase tracking-widest rounded-2xl disabled:opacity-20 disabled:grayscale transition-all hover:scale-[1.02] shadow-[0_0_30px_rgba(147,51,234,0.3)]"
                        >
                          Synthesize Gear
                        </button>
                      </div>

                      {/* Inventory for selection */}
                      <div className="bg-white/5 rounded-3xl p-8 border border-white/10 flex flex-col overflow-hidden">
                        <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-6">Eligible Items (+5)</h3>
                        <div className="grid grid-cols-2 gap-4 overflow-y-auto pr-2 custom-scrollbar">
                          {inventory.filter(item => item.enhanceLevel >= 5).map(item => {
                            const isBase = synthesisBase?.id === item.id;
                            const isMaterial = synthesisMaterial?.id === item.id;
                            const isCompatible = !synthesisBase || (item.baseId === synthesisBase.baseId && item.rarity === synthesisBase.rarity && item.id !== synthesisBase.id);
                            
                            return (
                              <div
                                key={item.id}
                                onClick={() => {
                                  if (isBase) setSynthesisBase(null);
                                  else if (isMaterial) setSynthesisMaterial(null);
                                  else if (!synthesisBase) setSynthesisBase(item);
                                  else if (isCompatible) setSynthesisMaterial(item);
                                }}
                                className={`p-4 rounded-xl border transition-all cursor-pointer ${isBase ? 'bg-cyan-500/20 border-cyan-500' : isMaterial ? 'bg-purple-500/20 border-purple-500' : isCompatible ? 'bg-white/5 border-white/10 hover:border-white/30' : 'opacity-20 grayscale cursor-not-allowed'}`}
                              >
                                <div className="text-xs font-bold">{item.name}</div>
                                <div className={`text-[8px] font-black uppercase ${getRarityColor(item.rarity)}`}>{Rarity[item.rarity]}</div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {isHandControl && (
          <div className="absolute bottom-6 right-6 z-20 w-48 h-36 bg-black/40 backdrop-blur-md rounded-2xl border border-white/10 overflow-hidden">
            <video 
              ref={videoRef} 
              className="w-full h-full object-cover scale-x-[-1]" 
              autoPlay 
              playsInline 
              muted 
            />
            {!isCameraReady && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                <div className="text-[10px] font-bold uppercase animate-pulse">Initializing Cam...</div>
              </div>
            )}
          </div>
        )}

        {gameState === GameState.UPGRADE && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-black/95 z-40 p-12"
          >
            <div className="text-center mb-12">
              <Star className="w-16 h-16 text-yellow-400 mx-auto mb-4 animate-pulse" />
              <h2 className="text-5xl font-black uppercase tracking-tighter">LEVEL UP!</h2>
              <p className="text-gray-500 uppercase tracking-widest text-sm">Select an enhancement</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl w-full">
              {currentUpgradeOptions.map(upgrade => (
                <button
                  key={upgrade.id}
                  onClick={() => applyUpgrade(upgrade.id)}
                  className="flex items-center gap-6 bg-white/5 hover:bg-white/10 border border-white/10 p-6 rounded-3xl transition-all text-left group"
                >
                  <div className="bg-white/10 p-4 rounded-2xl group-hover:scale-110 transition-transform">
                    {React.cloneElement(upgrade.icon as React.ReactElement, { className: 'w-8 h-8 text-cyan-400' })}
                  </div>
                  <div className="flex-1">
                    <div className="flex justify-between items-center mb-1">
                      <h3 className="text-xl font-bold">{upgrade.name}</h3>
                      <span className="text-xs font-mono text-cyan-500">LV.{upgrade.level + 1}</span>
                    </div>
                    <p className="text-sm text-gray-400 leading-relaxed">{upgrade.description}</p>
                  </div>
                </button>
              ))}
            </div>
          </motion.div>
        )}

        {gameState === GameState.BOSS_INTRO && (
          <motion.div 
            initial={{ opacity: 0, scale: 2 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.5 }}
            className="absolute inset-0 flex flex-col items-center justify-center z-50 pointer-events-none"
          >
            <div className="bg-red-600/20 backdrop-blur-xl border-y-4 border-red-600 w-full py-12 flex flex-col items-center gap-4">
              <Flame className="w-24 h-24 text-red-600 animate-bounce" />
              <h2 className="text-8xl font-black italic tracking-tighter text-red-600">WARNING</h2>
              <p className="text-2xl font-bold text-red-400 uppercase tracking-[1em]">Boss Entity Detected</p>
            </div>
          </motion.div>
        )}

        {gameState === GameState.CLEAR && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-cyan-950/90 z-50 p-12 text-center"
          >
            <Trophy className="w-24 h-24 text-yellow-400 mb-8 animate-bounce" />
            <h2 className="text-7xl font-black uppercase tracking-tighter mb-2">STAGE CLEAR</h2>
            <div className="text-xl text-cyan-200/60 uppercase tracking-[0.5em] mb-12">Mission Accomplished</div>
            
            <div className="grid grid-cols-2 gap-8 mb-16 w-full max-w-md">
              <div className="bg-black/40 p-8 rounded-3xl border border-cyan-500/20">
                <div className="text-xs font-bold text-cyan-400 uppercase tracking-widest mb-2">Final Score</div>
                <div className="text-5xl font-black">{score}</div>
              </div>
              <div className="bg-black/40 p-8 rounded-3xl border border-cyan-500/20">
                <div className="text-xs font-bold text-cyan-400 uppercase tracking-widest mb-2">Time Survived</div>
                <div className="text-5xl font-black">{Math.floor(gameTime / 60)}:{(Math.floor(gameTime % 60)).toString().padStart(2, '0')}</div>
              </div>
            </div>

            <button 
              onClick={() => setGameState(GameState.HOME)}
              className="bg-white text-black px-12 py-6 rounded-full font-black text-xl uppercase tracking-tighter hover:bg-cyan-100 transition-colors"
            >
              Return to Base
            </button>
          </motion.div>
        )}

        {gameState === GameState.VICTORY && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-cyan-950/90 z-50 p-12 text-center"
          >
            <Trophy className="w-24 h-24 text-cyan-400 mb-8 animate-bounce" />
            <h2 className="text-7xl font-black uppercase tracking-tighter mb-2">RAID VICTORY</h2>
            <div className="text-xl text-cyan-200/60 uppercase tracking-[0.5em] mb-12">Boss Neutralized</div>
            
            <div className="bg-black/40 p-12 rounded-3xl border border-cyan-500/20 mb-16">
              <div className="text-xs font-bold text-cyan-400 uppercase tracking-widest mb-2">Guild Achievement</div>
              <div className="text-2xl font-black">Giant Raid Boss defeated!</div>
            </div>

            <button 
              onClick={() => setGameState(GameState.HOME)}
              className="bg-white text-black px-12 py-6 rounded-full font-black text-xl uppercase tracking-tighter hover:bg-cyan-100 transition-colors"
            >
              Return to Base
            </button>
          </motion.div>
        )}

        {gameState === GameState.GAME_OVER && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-red-950/90 z-50 p-12 text-center"
          >
            <Flame className="w-20 h-20 text-red-500 mb-8" />
            <h2 className="text-7xl font-black uppercase tracking-tighter mb-2">CORE BREACH</h2>
            <div className="text-xl text-red-200/60 uppercase tracking-[0.5em] mb-12">System Offline</div>
            
            <div className="grid grid-cols-2 gap-8 mb-16 w-full max-w-md">
              <div className="bg-black/40 p-8 rounded-3xl border border-red-500/20">
                <div className="text-xs font-bold text-red-400 uppercase tracking-widest mb-2">Final Score</div>
                <div className="text-5xl font-black">{score}</div>
              </div>
              <div className="bg-black/40 p-8 rounded-3xl border border-red-500/20">
                <div className="text-xs font-bold text-red-400 uppercase tracking-widest mb-2">Level Reached</div>
                <div className="text-5xl font-black">{level}</div>
              </div>
            </div>

            <div className="flex flex-col gap-4">
              <button 
                onClick={() => startGame(currentStage)}
                className="flex items-center justify-center gap-4 bg-white text-black px-12 py-6 rounded-full font-black text-xl uppercase tracking-tighter hover:bg-red-100 transition-colors"
              >
                <RotateCcw className="w-6 h-6" />
                Retry Stage
              </button>
              <button 
                onClick={() => setGameState(GameState.HOME)}
                className="text-red-400/60 hover:text-red-400 text-sm font-bold uppercase tracking-widest transition-colors"
              >
                Return to Home
              </button>
            </div>
          </motion.div>
        )}

        {gameState === GameState.MATCHMAKING && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-black/90 z-50 p-12 text-center"
          >
            <div className="animate-spin mb-8">
              <Target className="w-20 h-20 text-cyan-500" />
            </div>
            <h2 className="text-5xl font-black uppercase tracking-tighter mb-4 text-cyan-400">Searching for Opponent</h2>
            <p className="text-xl text-white/60 mb-8">Please wait while we find a match...</p>
            <button 
              onClick={async () => {
                if (pvpUnsubscribeRef.current) pvpUnsubscribeRef.current();
                if (pvpTimeoutRef.current) clearTimeout(pvpTimeoutRef.current);
                if (user) {
                  await fetch('/api/matchmaking/leave', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ uid: user.uid, playerData: pvpPlayerDataRef.current })
                  }).catch(() => {});
                }
                setGameState(GameState.HOME);
              }}
              className="bg-white/10 text-white px-8 py-3 rounded-full font-bold uppercase tracking-widest hover:bg-white/20 transition-colors"
            >
              Cancel
            </button>
          </motion.div>
        )}

        {gameState === GameState.PVP_GAME_OVER && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-red-950/90 z-50 p-12 text-center"
          >
            <Flame className="w-20 h-20 text-red-500 mb-8" />
            <h2 className="text-7xl font-black uppercase tracking-tighter mb-2">DEFEAT</h2>
            <div className="text-xl text-red-200/60 uppercase tracking-[0.5em] mb-12">You were destroyed</div>
            <button 
              onClick={() => {
                setPvPMatchId(null);
                setPvPOpponent(null);
                pvpMatchIdRef.current = null;
                pvpOpponentRef.current = null;
                setGameState(GameState.HOME);
              }}
              className="bg-white text-black px-12 py-6 rounded-full font-black text-xl uppercase tracking-tighter hover:bg-red-100 transition-colors"
            >
              Return to Base
            </button>
          </motion.div>
        )}

        {gameState === GameState.PVP_VICTORY && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className="absolute inset-0 flex flex-col items-center justify-center bg-cyan-950/90 z-50 p-12 text-center"
          >
            <Trophy className="w-20 h-20 text-cyan-500 mb-8" />
            <h2 className="text-7xl font-black uppercase tracking-tighter mb-2">VICTORY</h2>
            <div className="text-xl text-cyan-200/60 uppercase tracking-[0.5em] mb-12">Opponent Destroyed</div>
            <button 
              onClick={() => {
                setPvPMatchId(null);
                setPvPOpponent(null);
                pvpMatchIdRef.current = null;
                pvpOpponentRef.current = null;
                setGameState(GameState.HOME);
              }}
              className="bg-white text-black px-12 py-6 rounded-full font-black text-xl uppercase tracking-tighter hover:bg-cyan-100 transition-colors"
            >
              Return to Base
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Guild Panel */}
      <GuildPanel 
        show={showGuildPanel}
        onClose={() => setShowGuildPanel(false)}
        myGuild={myGuild}
        allGuilds={allGuilds}
        createGuild={createGuild}
        joinGuild={joinGuild}
        leaveGuild={leaveGuild}
        messages={guildMessages}
        sendMessage={sendGuildMessage}
        addPerk={addGuildPerk}
        removePerk={removeGuildPerk}
        inventory={inventory}
        user={user}
        startRaid={startRaid}
        joinRaid={joinRaid}
        activeRaid={activeRaid}
        guildError={guildError}
        setGuildError={setGuildError}
      />

      {/* Admin Panel */}
      <AdminPanel 
        show={showAdminPanel}
        onClose={() => setShowAdminPanel(false)}
        allUsers={allUsers}
        selectedUser={selectedUserForAdmin}
        setSelectedUser={setSelectedUserForAdmin}
        gameData={selectedUserGameData}
        setGameData={setSelectedUserGameData}
        upgradesList={upgrades}
        generateEquipment={generateEquipment}
      />
    </div>
  );
}

// --- Guild Panel Component ---
interface GuildPanelProps {
  show: boolean;
  onClose: () => void;
  myGuild: Guild | null;
  allGuilds: Guild[];
  createGuild: (name: string, desc: string) => void;
  joinGuild: (id: string) => void;
  leaveGuild: () => void;
  messages: GuildMessage[];
  sendMessage: (text: string) => void;
  addPerk: (item: Equipment) => void;
  removePerk: (item: Equipment) => void;
  inventory: Equipment[];
  user: any;
  startRaid: () => void;
  joinRaid: () => void;
  activeRaid: GuildRaid | null;
  guildError: string;
  setGuildError: (err: string) => void;
}

const GuildPanel = ({ 
  show, onClose, myGuild, allGuilds, createGuild, joinGuild, leaveGuild, 
  messages, sendMessage, addPerk, removePerk, inventory, user, startRaid, joinRaid, activeRaid,
  guildError, setGuildError
}: GuildPanelProps) => {
  const [tab, setTab] = useState<'list' | 'my' | 'chat' | 'perks'>('list');
  const [newGuildName, setNewGuildName] = useState('');
  const [newGuildDesc, setNewGuildDesc] = useState('');
  const [chatMsg, setChatMsg] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (tab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, tab]);

  if (!show) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90 backdrop-blur-xl p-4">
      <div className="w-full max-w-4xl h-[80vh] bg-zinc-900 border border-white/10 rounded-3xl overflow-hidden flex flex-col text-white relative">
        {guildError && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-red-500/90 text-white px-6 py-3 rounded-full font-bold text-sm z-50 animate-bounce">
            {guildError}
            <button onClick={() => setGuildError('')} className="ml-4 opacity-50 hover:opacity-100">X</button>
          </div>
        )}
        <div className="p-6 border-b border-white/5 flex justify-between items-center bg-white/5">
          <div className="flex items-center gap-3">
            <Users className="text-cyan-400" size={24} />
            <h2 className="text-xl font-black uppercase tracking-tighter">Guild Network</h2>
          </div>
          <button onClick={onClose} className="text-zinc-500 hover:text-white"><X size={24}/></button>
        </div>

        <div className="flex border-b border-white/5 bg-black/20">
          <button onClick={() => setTab('list')} className={`px-6 py-3 text-xs font-bold uppercase tracking-widest transition-all ${tab === 'list' ? 'text-cyan-400 border-b-2 border-cyan-400' : 'text-zinc-500 hover:text-white'}`}>Guild List</button>
          {myGuild && (
            <>
              <button onClick={() => setTab('my')} className={`px-6 py-3 text-xs font-bold uppercase tracking-widest transition-all ${tab === 'my' ? 'text-cyan-400 border-b-2 border-cyan-400' : 'text-zinc-500 hover:text-white'}`}>My Guild</button>
              <button onClick={() => setTab('chat')} className={`px-6 py-3 text-xs font-bold uppercase tracking-widest transition-all ${tab === 'chat' ? 'text-cyan-400 border-b-2 border-cyan-400' : 'text-zinc-500 hover:text-white'}`}>Comms</button>
              <button onClick={() => setTab('perks')} className={`px-6 py-3 text-xs font-bold uppercase tracking-widest transition-all ${tab === 'perks' ? 'text-cyan-400 border-b-2 border-cyan-400' : 'text-zinc-500 hover:text-white'}`}>Perks</button>
            </>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-8">
          {tab === 'list' && (
            <div className="space-y-8">
              {!myGuild && (
                <div className="bg-white/5 p-6 rounded-2xl border border-white/10 space-y-4">
                  <h3 className="text-sm font-bold uppercase tracking-widest text-cyan-400">Establish New Guild</h3>
                  <div className="grid grid-cols-2 gap-4">
                    <input 
                      type="text" 
                      placeholder="Guild Name" 
                      value={newGuildName}
                      onChange={(e) => setNewGuildName(e.target.value)}
                      className="bg-black border border-white/10 rounded-xl p-3 text-sm outline-none focus:border-cyan-500"
                    />
                    <input 
                      type="text" 
                      placeholder="Description" 
                      value={newGuildDesc}
                      onChange={(e) => setNewGuildDesc(e.target.value)}
                      className="bg-black border border-white/10 rounded-xl p-3 text-sm outline-none focus:border-cyan-500"
                    />
                  </div>
                  <button 
                    onClick={() => {
                      if (newGuildName) {
                        createGuild(newGuildName, newGuildDesc);
                        setTab('my');
                      }
                    }}
                    className="w-full bg-cyan-500 text-black font-black py-3 rounded-xl uppercase text-xs tracking-widest hover:bg-cyan-400 transition-all"
                  >
                    Create Guild
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4">
                <h3 className="text-xs font-bold text-zinc-500 uppercase tracking-widest">Active Guilds</h3>
                {allGuilds.map(g => {
                  const hasPerks = g.perkSlots && g.perkSlots.length > 0;
                  const highestRarity = hasPerks ? 
                    g.perkSlots.reduce((max, item) => item.rarity > max ? item.rarity : max, 0) : null;
                  const rarityName = highestRarity !== null ? Rarity[highestRarity] : '';

                  return (
                    <div key={g.id} className="bg-black/40 p-6 rounded-2xl border border-white/5 flex justify-between items-center hover:border-white/20 transition-all">
                      <div>
                        <h4 className="text-lg font-black text-white uppercase tracking-tighter">{g.name}</h4>
                        <p className="text-zinc-500 text-xs mt-1">{g.description}</p>
                        <div className="mt-2 text-sm font-bold text-cyan-400">
                          {hasPerks ? `Join and receive one ${rarityName} item!` : 'No perks available'}
                        </div>
                        <div className="flex gap-4 mt-3 text-[10px] font-bold text-zinc-600 uppercase">
                          <span>Leader: {g.leaderName}</span>
                          <span>Members: {g.members.length}</span>
                        </div>
                      </div>
                      {!myGuild && (
                        <button 
                          onClick={() => joinGuild(g.id)}
                          className="bg-white text-black px-6 py-2 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-cyan-400 transition-all"
                        >
                          Join Guild
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'my' && myGuild && (
            <div className="space-y-8">
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="text-4xl font-black text-white uppercase tracking-tighter">{myGuild.name}</h3>
                  <p className="text-zinc-500 mt-2">{myGuild.description}</p>
                </div>
                <button 
                  onClick={leaveGuild}
                  className="text-red-500 text-[10px] font-bold uppercase tracking-widest hover:underline"
                >
                  Leave Guild
                </button>
              </div>

              <div className="grid grid-cols-2 gap-8">
                <div className="bg-black/40 p-6 rounded-2xl border border-white/5">
                  <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-widest mb-4">Members</h4>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-2 scrollbar-hide">
                    {myGuild.members?.map(uid => (
                      <div key={uid} className="flex items-center gap-2 p-2 rounded-lg bg-white/5">
                        <div className="w-2 h-2 rounded-full bg-cyan-400" />
                        <span className="text-sm font-bold">{uid === myGuild.leaderId ? '👑 ' : ''}{uid}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-black/40 p-6 rounded-2xl border border-white/5">
                  <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-widest mb-4">Giant Raid</h4>
                  <p className="text-xs text-zinc-500 mb-4">A Giant Raid can be started when 2 or more guild members are online.</p>
                  
                  {activeRaid && activeRaid.status === 'active' ? (
                    <div className="space-y-4">
                      <div className="p-4 bg-red-500/20 border border-red-500/30 rounded-xl animate-pulse">
                        <div className="text-[10px] font-bold text-red-400 uppercase text-center mb-2">Raid in Progress!</div>
                        <div className="h-2 bg-black/40 rounded-full overflow-hidden">
                          <div className="h-full bg-red-500" style={{ width: `${(activeRaid.bossHp / activeRaid.maxBossHp) * 100}%` }} />
                        </div>
                      </div>
                      <button 
                        onClick={() => {
                          joinRaid();
                          onClose();
                        }}
                        className="w-full py-4 rounded-xl font-black uppercase text-xs tracking-widest transition-all bg-red-500 text-white hover:bg-red-400"
                      >
                        Join Giant Raid
                      </button>
                    </div>
                  ) : (
                    <button 
                      onClick={() => {
                        startRaid();
                        onClose();
                      }}
                      disabled={myGuild.members.length < 2 || myGuild.leaderId !== user?.uid}
                      className={`w-full py-4 rounded-xl font-black uppercase text-xs tracking-widest transition-all ${myGuild.members.length >= 2 && myGuild.leaderId === user?.uid ? 'bg-red-500 text-white hover:bg-red-400' : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'}`}
                    >
                      {myGuild.leaderId !== user?.uid ? 'Leader Only' : 'Start Giant Raid'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'chat' && myGuild && (
            <div className="h-full flex flex-col">
              <div className="flex-1 overflow-y-auto space-y-4 pr-4 scrollbar-hide mb-4">
                {messages.map(msg => (
                  <div key={msg.id} className={`flex flex-col ${msg.senderId === user?.uid ? 'items-end' : 'items-start'}`}>
                    <span className="text-[10px] font-bold text-zinc-500 uppercase mb-1">{msg.senderName}</span>
                    <div className={`px-4 py-2 rounded-2xl text-sm max-w-[80%] ${msg.senderId === user?.uid ? 'bg-cyan-500 text-black' : 'bg-zinc-800 text-white'}`}>
                      {msg.text}
                    </div>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>
              <form 
                onSubmit={(e) => {
                  e.preventDefault();
                  if (chatMsg) {
                    sendMessage(chatMsg);
                    setChatMsg('');
                  }
                }}
                className="flex gap-2"
              >
                <input 
                  type="text" 
                  value={chatMsg}
                  onChange={(e) => setChatMsg(e.target.value)}
                  placeholder="Type message..."
                  className="flex-1 bg-black border border-white/10 rounded-xl px-4 py-3 text-sm outline-none focus:border-cyan-500"
                />
                <button type="submit" className="bg-cyan-500 text-black px-6 rounded-xl font-black uppercase text-xs tracking-widest hover:bg-cyan-400 transition-all">
                  Send
                </button>
              </form>
            </div>
          )}

          {tab === 'perks' && myGuild && (
            <div className="space-y-8">
              <div className="bg-cyan-500/10 border border-cyan-500/20 p-6 rounded-2xl">
                <h3 className="text-xl font-black text-cyan-400 uppercase tracking-tighter mb-2">Guild Perks</h3>
                <p className="text-xs text-zinc-400">Join the guild to randomly receive one of the perks below!</p>
              </div>

              <div className="grid grid-cols-4 gap-4">
                {[0, 1, 2, 3].map(i => {
                  const item = myGuild.perkSlots?.[i];
                  return (
                    <div key={i} className="aspect-square bg-black/40 rounded-2xl border border-white/5 flex flex-col items-center justify-center p-4 relative group">
                      {item ? (
                        <>
                          <div className={`w-full h-full rounded-xl flex flex-col items-center justify-center text-center ${getRarityColor(item.rarity)}`}>
                            <div className="text-[10px] font-black uppercase leading-tight">{item.name}</div>
                            <div className="text-[8px] opacity-50 mt-1">{Rarity[item.rarity]}</div>
                          </div>
                          {myGuild.leaderId === user?.uid && (
                            <button 
                              onClick={() => removePerk(item)}
                              className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              <X size={14} />
                            </button>
                          )}
                        </>
                      ) : (
                        <div className="text-[10px] font-bold text-zinc-700 uppercase">Empty Slot</div>
                      )}
                    </div>
                  );
                })}
              </div>

              {myGuild.leaderId === user?.uid && (
                <div className="space-y-4">
                  <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-widest">Add Perk from Inventory</h4>
                  <div className="grid grid-cols-6 gap-2 max-h-48 overflow-y-auto pr-2 scrollbar-hide">
                    {inventory.map(item => (
                      <button 
                        key={item.id}
                        onClick={() => addPerk(item)}
                        className={`aspect-square rounded-lg border border-white/10 flex flex-col items-center justify-center p-1 hover:border-cyan-500 transition-all ${getRarityColor(item.rarity)}`}
                      >
                        <div className="text-[8px] font-bold truncate w-full text-center">{item.name}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
interface AdminPanelProps {
  show: boolean;
  onClose: () => void;
  allUsers: UserProfile[];
  selectedUser: UserProfile | null;
  setSelectedUser: (u: UserProfile | null) => void;
  gameData: any;
  setGameData: (data: any) => void;
  upgradesList: Upgrade[];
  generateEquipment: (stage: StageType, forcedRarity?: Rarity) => Equipment;
}

const AdminPanel = ({ show, onClose, allUsers, selectedUser, setSelectedUser, gameData, setGameData, upgradesList, generateEquipment }: AdminPanelProps) => {
  const [selectedRarity, setSelectedRarity] = useState<Rarity>(Rarity.LEGENDARY);

  useEffect(() => {
    if (gameData && selectedUser) {
      const timer = setTimeout(() => {
        setDoc(doc(db, 'gameData', selectedUser.uid), gameData).catch(err => {
          console.error("Admin save failed", err);
        });
      }, 3000); // Debounce save increased to 3s
      return () => clearTimeout(timer);
    }
  }, [gameData, selectedUser]);

  if (!show) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90 backdrop-blur-xl p-4">
      <div className="w-full max-w-5xl h-[80vh] bg-zinc-900 border border-white/10 rounded-3xl overflow-hidden flex flex-col text-white">
        <div className="p-6 border-b border-white/5 flex justify-between items-center bg-white/5">
          <div className="flex items-center gap-3">
            <ShieldCheck className="text-red-500" size={24} />
            <h2 className="text-xl font-black uppercase tracking-tighter">System Administrator Panel</h2>
          </div>
          <button onClick={onClose} className="text-zinc-500 hover:text-white"><X size={24}/></button>
        </div>

        <div className="flex-1 flex overflow-hidden">
          {/* User List */}
          <div className="w-64 border-r border-white/5 overflow-y-auto p-4 space-y-2">
            <h3 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest mb-4">Pilot Registry</h3>
            {allUsers.length === 0 ? (
              <div className="text-zinc-500 text-[10px] p-4 text-center border border-dashed border-white/10 rounded-xl">
                No users found or permission denied. Check console for errors.
              </div>
            ) : (
              allUsers.map(u => (
                <button
                  key={u.uid}
                  onClick={() => {
                    setSelectedUser(u);
                  }}
                  className={`w-full text-left p-3 rounded-xl transition-all ${selectedUser?.uid === u.uid ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'hover:bg-white/5 text-zinc-400'}`}
                >
                  <div className="text-sm font-bold truncate">{u.username}</div>
                  <div className="text-[10px] opacity-50 truncate">{u.uid}</div>
                </button>
              ))
            )}
          </div>

          {/* Editor */}
          <div className="flex-1 overflow-y-auto p-8">
            {selectedUser && gameData ? (
              <div className="space-y-8">
                <div className="flex justify-between items-end">
                  <div>
                    <h3 className="text-2xl font-black text-white uppercase tracking-tighter">{selectedUser.username}</h3>
                    <p className="text-zinc-500 text-xs">UID: {selectedUser.uid}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-[10px] text-zinc-500 uppercase font-bold animate-pulse">Real-time Sync Active</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-8">
                  <div className="space-y-4">
                    <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-widest">Core Stats</h4>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[10px] text-zinc-600 uppercase mb-1">Level</label>
                        <input 
                          type="number" 
                          value={gameData.level}
                          onChange={(e) => setGameData({...gameData, level: parseInt(e.target.value)})}
                          className="w-full bg-black border border-white/10 rounded-lg p-2 text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-600 uppercase mb-1">XP</label>
                        <input 
                          type="number" 
                          value={gameData.xp}
                          onChange={(e) => setGameData({...gameData, xp: parseInt(e.target.value)})}
                          className="w-full bg-black border border-white/10 rounded-lg p-2 text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-600 uppercase mb-1">Score</label>
                        <input 
                          type="number" 
                          value={gameData.score}
                          onChange={(e) => setGameData({...gameData, score: parseInt(e.target.value)})}
                          className="w-full bg-black border border-white/10 rounded-lg p-2 text-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-widest">Upgrades</h4>
                    <div className="grid grid-cols-1 gap-2 max-h-64 overflow-y-auto pr-2 scrollbar-hide">
                      {upgradesList.map(u => {
                        const userUpgrade = gameData.upgrades?.find((su: any) => su.id === u.id) || { id: u.id, level: 0 };
                        return (
                          <div key={u.id} className="flex items-center justify-between bg-black/40 p-2 rounded-lg border border-white/5">
                            <span className="text-[10px] font-bold text-zinc-400">{u.name}</span>
                            <input 
                              type="number" 
                              value={userUpgrade.level}
                              onChange={(e) => {
                                const newUpgrades = [...(gameData.upgrades || [])];
                                const idx = newUpgrades.findIndex((su: any) => su.id === u.id);
                                if (idx >= 0) newUpgrades[idx] = { ...newUpgrades[idx], level: parseInt(e.target.value) };
                                else newUpgrades.push({ id: u.id, level: parseInt(e.target.value) });
                                setGameData({...gameData, upgrades: newUpgrades});
                              }}
                              className="w-16 bg-black border border-white/10 rounded p-1 text-xs text-center text-white"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <h4 className="text-xs font-bold text-zinc-500 uppercase tracking-widest">Inventory Management</h4>
                  <div className="grid grid-cols-3 gap-4 max-h-64 overflow-y-auto pr-2 scrollbar-hide">
                    {gameData.inventory?.map((item: Equipment, idx: number) => (
                      <div key={item.id} className={`p-3 rounded-xl border border-white/10 bg-black/40 relative group`}>
                        <div className="text-[10px] font-bold text-white truncate">{item.name}</div>
                        <div className="text-[8px] text-zinc-500">{Rarity[item.rarity]} | LV.{item.enhanceLevel}</div>
                        <button 
                          onClick={() => {
                            const newInv = [...gameData.inventory];
                            newInv.splice(idx, 1);
                            setGameData({...gameData, inventory: newInv});
                          }}
                          className="absolute top-1 right-1 p-1 bg-red-500/20 text-red-500 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <X size={10} />
                        </button>
                      </div>
                    ))}
                    <div className="border-2 border-dashed border-white/10 rounded-xl flex flex-col items-center justify-center p-2 gap-2">
                      <select 
                        value={selectedRarity}
                        onChange={(e) => setSelectedRarity(Number(e.target.value))}
                        className="w-full bg-black border border-white/10 rounded text-xs text-white p-1"
                      >
                        {Object.keys(Rarity).filter(k => isNaN(Number(k))).map((k) => (
                          <option key={k} value={Rarity[k as keyof typeof Rarity]}>{k}</option>
                        ))}
                      </select>
                      <button 
                        onClick={() => {
                          const newItem = generateEquipment(StageType.DEEP_CITY, selectedRarity);
                          setGameData({
                            ...gameData,
                            inventory: [...(gameData.inventory || []), newItem]
                          });
                        }}
                        className="w-full bg-white/10 hover:bg-white/20 text-white rounded p-1 flex items-center justify-center transition-all"
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-zinc-600">
                <ShieldCheck size={48} className="mb-4 opacity-20" />
                <p className="uppercase tracking-widest text-sm font-bold">Select a pilot to modify data</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
