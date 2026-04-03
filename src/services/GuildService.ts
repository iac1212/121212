import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { db } from '../firebase';
import { collection, doc, setDoc, getDocs, updateDoc, deleteDoc, onSnapshot, query, where } from 'firebase/firestore';

// This service acts as a bridge.
// If Supabase is configured, it uses Supabase (PostgreSQL).
// Otherwise, it falls back to Firebase Firestore for development convenience.

export class GuildService {
  static async createGuild(name: string, description: string, leaderId: string, leaderName: string) {
    if (isSupabaseConfigured()) {
      const { data, error } = await supabase
        .from('guilds')
        .insert([{ name, description, leader_id: leaderId, leader_name: leaderName }])
        .select()
        .single();
      if (error) throw error;
      return data;
    } else {
      // Fallback to Firebase
      const guildRef = doc(collection(db, 'guilds'));
      await setDoc(guildRef, {
        name,
        description,
        leaderId,
        leaderName,
        members: [leaderId],
        perkSlots: [],
        createdAt: new Date()
      });
      return guildRef.id;
    }
  }

  static async joinGuild(guildId: string, userId: string) {
    if (isSupabaseConfigured()) {
      // In a real relational DB, this would be an insert into a guild_members table
      const { error } = await supabase
        .from('guild_members')
        .insert([{ guild_id: guildId, user_id: userId }]);
      if (error) throw error;
    } else {
      // Firebase fallback is handled in App.tsx currently
    }
  }
}
