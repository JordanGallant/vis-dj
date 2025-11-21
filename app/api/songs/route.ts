// FILE: app/api/songs/route.ts
import { NextResponse } from 'next/server';
import { BlobServiceClient } from '@azure/storage-blob';
import { parseBuffer } from 'music-metadata';
import { createClient } from 'redis';

interface SongData {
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

// Helper function to convert stream to buffer
async function streamToBuffer(readableStream: NodeJS.ReadableStream): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    readableStream.on('data', (data) => {
      chunks.push(data instanceof Buffer ? data : Buffer.from(data));
    });
    readableStream.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    readableStream.on('error', reject);
  });
}

export async function GET(): Promise<NextResponse> {
  let redisClient = createClient({
    username: 'default',
    password: process.env.REDIS_PASSWORD || 'BqkOfUe6FNNFOlh6jn2ZCQrDJ1Y9RiAQ',
    socket: {
      host: process.env.REDIS_HOST || 'redis-19701.c266.us-east-1-3.ec2.cloud.redislabs.com',
      port: parseInt(process.env.REDIS_PORT || '19701'),
    },
  });

  try {
    console.log('Connecting to Redis...');
    await redisClient.connect();
    console.log('Connected to Redis');

    // Check if we have cached data
    const cachedSongs = await redisClient.get('songs:metadata');
    if (cachedSongs) {
      console.log('Returning cached songs data');
      const songs = JSON.parse(cachedSongs) as SongData[];
      
      // Enrich songs with BPM/Key from Redis
      const enrichedSongs = await Promise.all(
        songs.map(async (song) => {
          try {
            const analysisKey = `audio:analysis:${song.name}`;
            const analysisData = await redisClient.get(analysisKey);
            
            if (analysisData) {
              const analysis = JSON.parse(analysisData);
              return {
                ...song,
                bpm: analysis.bpm || song.bpm,
                key: analysis.key || song.key
              };
            }
          } catch (err) {
            console.warn(`Could not fetch analysis for ${song.name}:`, err);
          }
          return song;
        })
      );

      await redisClient.disconnect();
      return NextResponse.json(
        { songs: enrichedSongs, cached: true },
        { status: 200 }
      );
    }

    // If not cached, fetch from Azure
    const connectionString = process.env.AZURE_STORAGE_CONNECTION_STRING;

    if (!connectionString) {
      console.error('AZURE_STORAGE_CONNECTION_STRING is not set');
      await redisClient.disconnect();
      return NextResponse.json(
        { error: 'Azure Storage connection string is not configured' },
        { status: 500 }
      );
    }

    const songsContainerName = 'songs';

    console.log('Connecting to Azure Blob Storage...');
    const blobServiceClient =
      BlobServiceClient.fromConnectionString(connectionString);
    const songsContainerClient = blobServiceClient.getContainerClient(
      songsContainerName
    );

    console.log('Listing blobs in container:', songsContainerName);
    const songList: SongData[] = [];

    for await (const blob of songsContainerClient.listBlobsFlat()) {
      const fileExtension = blob.name.split('.').pop()?.toLowerCase();

      if (
        fileExtension === 'mp3' ||
        fileExtension === 'wav' ||
        fileExtension === 'm4a'
      ) {
        console.log('Processing blob:', blob.name);

        const blobClient = songsContainerClient.getBlobClient(blob.name);
        const url = blobClient.url;

        try {
          // Download the blob
          console.log(`Downloading ${blob.name}...`);
          const downloadResponse = await blobClient.download(0);

          if (!downloadResponse.readableStreamBody) {
            throw new Error('No readable stream body');
          }

          const buffer = await streamToBuffer(
            downloadResponse.readableStreamBody
          );
          console.log(
            `Downloaded ${blob.name}, size: ${buffer.length} bytes`
          );

          // Parse metadata
          const metadata = await parseBuffer(buffer, {
            mimeType: `audio/${fileExtension}`,
          });

          console.log(`Metadata extracted for ${blob.name}`);

          const songData: SongData = {
            name: blob.name,
            url: url,
            title:
              metadata.common.title ||
              blob.name.replace(/\.(mp3|wav|m4a)$/i, ''),
            artist: metadata.common.artist || 'Unknown Artist',
            album: metadata.common.album || 'Unknown Album',
            genre: metadata.common.genre?.[0] || 'Unknown',
            year: metadata.common.year || null,
            duration: metadata.format.duration || null,
            bpm: null,
            key: null,
            albumArtUrl: null,
          };

          songList.push(songData);

          // Store individual song in Redis
          await redisClient.set(
            `song:${blob.name}`,
            JSON.stringify(songData),
            { EX: 86400 }
          );
        } catch (error) {
          console.error(
            `Error processing ${blob.name}:`,
            error instanceof Error ? error.message : String(error)
          );

          // Fallback song entry
          const fallbackSong: SongData = {
            name: blob.name,
            url: url,
            title: blob.name.replace(/\.(mp3|wav|m4a)$/i, '').replace(/[-_]/g, ' '),
            artist: 'Unknown Artist',
            album: 'Unknown Album',
            genre: 'Unknown',
            year: null,
            duration: null,
            bpm: null,
            key: null,
            albumArtUrl: null,
          };
          songList.push(fallbackSong);
        }
      }
    }

    // Cache the song list in Redis
    await redisClient.set('songs:metadata', JSON.stringify(songList), {
      EX: 3600,
    });

    console.log(
      `Successfully processed ${songList.length} songs and cached in Redis`
    );

    // Enrich with BPM/Key from Redis
    const enrichedSongs = await Promise.all(
      songList.map(async (song) => {
        try {
          const analysisKey = `audio:analysis:${song.name}`;
          const analysisData = await redisClient.get(analysisKey);
          
          if (analysisData) {
            const analysis = JSON.parse(analysisData);
            return {
              ...song,
              bpm: analysis.bpm || song.bpm,
              key: analysis.key || song.key
            };
          }
        } catch (err) {
          console.warn(`Could not fetch analysis for ${song.name}:`, err);
        }
        return song;
      })
    );

    await redisClient.disconnect();

    return NextResponse.json(
      { songs: enrichedSongs, cached: false },
      { status: 200 }
    );
  } catch (error) {
    console.error(
      'Error fetching songs:',
      error instanceof Error ? error.message : String(error)
    );

    try {
      await redisClient.disconnect();
    } catch (disconnectError) {
      console.error('Error disconnecting Redis:', disconnectError);
    }

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Failed to fetch songs from Azure Storage',
      },
      { status: 500 }
    );
  }
}