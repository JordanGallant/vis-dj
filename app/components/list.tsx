import React, { useState, useEffect } from 'react';
import { Music, Loader2, AlertCircle, Play, Pause, Clock, RefreshCw, SkipBack, SkipForward, X } from 'lucide-react';

interface Song {
  name: string;
  url: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number | null;
  duration: number | null;
  bpm: number | null;
  key: string | null;
  albumArtUrl: string | null;
}

export default function AzureSongsList() {
  const [songs, setSongs] = useState<Song[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [currentlyPlaying, setCurrentlyPlaying] = useState<string | null>(null);
  const [audioElement, setAudioElement] = useState<HTMLAudioElement | null>(null);
  const [isCached, setIsCached] = useState<boolean>(false);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isOpen, setIsOpen] = useState<boolean>(false);

  useEffect(() => {
    fetchSongs();
    
    return () => {
      if (audioElement) {
        audioElement.pause();
        audioElement.src = '';
      }
    };
  }, []);

  useEffect(() => {
    if (audioElement) {
      audioElement.onended = () => {
        const nextIndex = (currentIndex + 1) % songs.length;
        playAtIndex(nextIndex);
      };
    }
  }, [currentIndex, songs]);

  const fetchSongs = async () => {
    try {
      setLoading(true);
      setError(null);

      const response = await fetch('/api/songs');
      
      if (!response.ok) {
        throw new Error(`Failed to fetch songs: ${response.status}`);
      }

      const data = await response.json();
      
      if (data.error) {
        throw new Error(data.error);
      }

      setSongs(data.songs || []);
      setIsCached(data.cached || false);
      
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
      console.error('Error fetching songs:', err);
    } finally {
      setLoading(false);
    }
  };

  const playAtIndex = (index: number) => {
    if (index < 0 || index >= songs.length) return;
    const song = songs[index];
    setCurrentIndex(index);
    togglePlay(song);
  };

  const togglePlay = (song: Song) => {
    if (currentlyPlaying === song.url) {
      audioElement?.pause();
      setCurrentlyPlaying(null);
    } else {
      if (audioElement) {
        audioElement.pause();
      }
      
      const audio = new Audio(song.url);
      audio.play().catch(err => console.error('Playback error:', err));
      
      setAudioElement(audio);
      setCurrentlyPlaying(song.url);
    }
  };

  const formatDuration = (seconds: number | null) => {
    if (!seconds) return '';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Floating button when closed
  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 w-16 h-16 bg-gradient-to-br from-purple-600 to-purple-800 hover:from-purple-500 hover:to-purple-700 text-white rounded-full shadow-lg flex items-center justify-center transition transform hover:scale-110 z-40"
        title="Open playlist"
      >
        <Music className="w-8 h-8" />
        {currentlyPlaying && (
          <div className="absolute inset-0 rounded-full animate-pulse bg-purple-500 opacity-30"></div>
        )}
      </button>
    );
  }

  // Open playlist modal
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-gradient-to-br from-slate-900 to-slate-800 rounded-lg shadow-2xl w-full max-w-2xl h-[600px] flex flex-col border border-slate-700">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-purple-900 to-purple-800 rounded-t-lg p-6 shadow-lg border-b border-purple-700 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Music className="w-8 h-8 text-purple-300" />
            <div>
              <h1 className="text-2xl font-bold text-white">Revival Records</h1>
              <p className="text-purple-200 text-sm">
                {songs.length} {songs.length === 1 ? 'song' : 'songs'}
                {isCached && <span className="ml-2 text-purple-300">(Cached)</span>}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={fetchSongs}
              className="flex items-center gap-2 bg-purple-700 hover:bg-purple-600 text-white px-3 py-2 rounded-lg transition"
              title="Refresh cache"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => setIsOpen(false)}
              className="p-2 hover:bg-purple-700 text-white rounded-lg transition"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {loading ? (
            <div className="flex-1 flex items-center justify-center">
              <Loader2 className="w-12 h-12 animate-spin text-purple-500" />
            </div>
          ) : error ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <div className="text-center">
                <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
                <p className="text-slate-300 mb-4">{error}</p>
                <button
                  onClick={fetchSongs}
                  className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-lg transition"
                >
                  Retry
                </button>
              </div>
            </div>
          ) : songs.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-center">
              <div>
                <Music className="w-16 h-16 text-slate-600 mx-auto mb-4" />
                <p className="text-slate-400">No songs found</p>
              </div>
            </div>
          ) : (
            <>
              {/* Playlist */}
              <div className="bg-slate-800 overflow-y-auto scrollbar-thin scrollbar-thumb-purple-600 scrollbar-track-slate-700 flex-1">
                {songs.map((song, index) => (
                  <div
                    key={song.name}
                    className={`flex items-center gap-3 px-4 py-3 border-b border-slate-700 hover:bg-slate-700 transition cursor-pointer ${
                      currentlyPlaying === song.url ? 'bg-purple-900/40' : ''
                    }`}
                    onClick={() => togglePlay(song)}
                  >
                    {/* Album Art Thumbnail */}
                    <div className="w-10 h-10 rounded flex-shrink-0 bg-gradient-to-br from-purple-600 to-blue-600 overflow-hidden">
                      {song.albumArtUrl ? (
                        <img
                          src={song.albumArtUrl}
                          alt={song.title}
                          className="w-full h-full object-cover"
                          onError={(e) => (e.target as HTMLImageElement).style.display = 'none'}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Music className="w-5 h-5 text-purple-300 opacity-70" />
                        </div>
                      )}
                    </div>

                    {/* Song Info */}
                    <div className="flex-1 min-w-0">
                      <p className={`font-semibold truncate text-sm ${currentlyPlaying === song.url ? 'text-purple-300' : 'text-white'}`}>
                        {song.title}
                      </p>
                      <p className="text-slate-400 text-xs truncate">
                        {song.artist}
                      </p>
                    </div>

                    {/* Duration & BPM */}
                    <div className="flex items-center gap-2 text-slate-400 text-xs flex-shrink-0">
                      {song.duration && (
                        <span>{formatDuration(song.duration)}</span>
                      )}
                      {song.key && (
                        <span className="bg-blue-600/30 px-2 py-1 rounded text-blue-300">
                          {song.key}
                        </span>
                      )}
                      {song.bpm && (
                        <span className="bg-purple-600/30 px-2 py-1 rounded text-purple-300">
                          {song.bpm} BPM
                        </span>
                      )}
                    </div>

                    {/* Play Button */}
                    <button
                      className="w-8 h-8 rounded-full flex items-center justify-center bg-purple-600 hover:bg-purple-500 text-white flex-shrink-0 transition"
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePlay(song);
                      }}
                    >
                      {currentlyPlaying === song.url ? (
                        <Pause className="w-4 h-4" />
                      ) : (
                        <Play className="w-4 h-4 ml-0.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>

              {currentlyPlaying && (
                <div className="bg-gradient-to-r from-purple-900 to-purple-800 p-4 shadow-lg border-t border-purple-700 rounded-b-lg">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <p className="text-purple-200 text-xs uppercase tracking-wider">Now Playing</p>
                      <p className="text-white font-semibold truncate text-sm">
                        {songs[currentIndex]?.title}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <button
                        onClick={() => playAtIndex(currentIndex - 1)}
                        className="p-2 hover:bg-purple-700 rounded-lg transition"
                      >
                        <SkipBack className="w-4 h-4 text-white" />
                      </button>
                      <button
                        onClick={() => togglePlay(songs[currentIndex])}
                        className="p-2 bg-purple-600 hover:bg-purple-500 rounded-lg transition"
                      >
                        {currentlyPlaying ? (
                          <Pause className="w-4 h-4 text-white" />
                        ) : (
                          <Play className="w-4 h-4 text-white ml-0.5" />
                        )}
                      </button>
                      <button
                        onClick={() => playAtIndex(currentIndex + 1)}
                        className="p-2 hover:bg-purple-700 rounded-lg transition"
                      >
                        <SkipForward className="w-4 h-4 text-white" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}