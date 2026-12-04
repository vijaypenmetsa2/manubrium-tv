// DeviceProfile for LG webOS: the TV's hardware pipeline decodes a lot natively,
// so most files direct play. Everything is probed rather than assumed.
import { getSettings } from '../lib/settings.js';

export const isWebOS = /web0s|webos/i.test(navigator.userAgent);

let caps = null;
export function capabilities() {
  if (caps) return caps;
  const v = document.createElement('video');
  const can = (t) => {
    try {
      const r = v.canPlayType(t);
      return r === 'probably' || r === 'maybe';
    } catch {
      return false;
    }
  };
  caps = {
    hevc: can('video/mp4; codecs="hvc1.2.4.L153.B0"') || can('video/mp4; codecs="hev1.1.6.L150.B0"') || isWebOS,
    hevc10: can('video/mp4; codecs="hvc1.2.4.L153.B0"') || isWebOS,
    vp9: can('video/webm; codecs="vp9"'),
    av1: can('video/mp4; codecs="av01.0.15M.10"'),
    dv: can('video/mp4; codecs="dvh1.05.06"') || can('video/mp4; codecs="dvhe.05.06"'),
    hdr: isWebOS || (window.matchMedia && matchMedia('(dynamic-range: high)').matches),
    ac3: can('audio/mp4; codecs="ac-3"') || isWebOS,
    eac3: can('audio/mp4; codecs="ec-3"') || isWebOS,
    dts: can('audio/mp4; codecs="dtsc"') || can('audio/vnd.dts'),
    flac: can('audio/flac') || isWebOS,
    opus: can('audio/webm; codecs="opus"') || isWebOS,
    mkv: isWebOS || can('video/x-matroska'),
    ts: isWebOS || can('video/mp2t'),
  };
  return caps;
}

export function deviceProfile() {
  const c = capabilities();
  const s = getSettings();
  const vids = ['h264', c.hevc && 'hevc', c.vp9 && 'vp9', c.av1 && 'av1', 'mpeg2video', 'vc1'].filter(Boolean).join(',');
  const auds = ['aac', 'mp3', 'mp2', c.ac3 && 'ac3', c.eac3 && 'eac3', c.dts && 'dts', c.dts && 'dca', c.flac && 'flac', c.opus && 'opus', 'vorbis', 'pcm_s16le', 'pcm_s24le']
    .filter(Boolean)
    .join(',');
  const ranges = ['SDR', c.hdr && 'HDR10', c.hdr && 'HDR10Plus', c.hdr && 'HLG', c.dv && 'DOVI', c.hdr && 'DOVIWithHDR10', c.hdr && 'DOVIWithHLG', 'DOVIWithSDR']
    .filter(Boolean)
    .join('|');
  const max = s.maxBitrate || 200_000_000;

  const direct = [
    { Container: 'mp4,m4v,mov', Type: 'Video', VideoCodec: vids, AudioCodec: auds },
    { Container: 'webm', Type: 'Video', VideoCodec: 'vp8,vp9,av1', AudioCodec: 'vorbis,opus' },
  ];
  if (c.mkv) direct.push({ Container: 'mkv', Type: 'Video', VideoCodec: vids, AudioCodec: auds });
  if (c.ts) direct.push({ Container: 'ts,mpegts,m2ts', Type: 'Video', VideoCodec: vids, AudioCodec: auds });

  return {
    Name: 'Manubrium TV',
    MaxStreamingBitrate: max,
    MaxStaticBitrate: max,
    MusicStreamingTranscodingBitrate: 384000,
    DirectPlayProfiles: direct,
    TranscodingProfiles: [
      {
        Container: 'ts',
        Type: 'Video',
        Protocol: 'hls',
        Context: 'Streaming',
        VideoCodec: c.hevc ? 'h264,hevc' : 'h264',
        AudioCodec: ['aac', 'mp3', c.ac3 && 'ac3', c.eac3 && 'eac3'].filter(Boolean).join(','),
        MaxAudioChannels: '6',
        MinSegments: 1,
        BreakOnNonKeyFrames: true,
      },
    ],
    ContainerProfiles: [],
    CodecProfiles: [
      {
        Type: 'Video',
        Codec: 'h264',
        Conditions: [
          { Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high|main|baseline|constrained baseline', IsRequired: false },
          { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '52', IsRequired: false },
          { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false },
        ],
      },
      {
        Type: 'Video',
        Codec: 'hevc',
        Conditions: [
          { Condition: 'EqualsAny', Property: 'VideoProfile', Value: c.hevc10 ? 'main|main 10' : 'main', IsRequired: false },
          { Condition: 'EqualsAny', Property: 'VideoRangeType', Value: ranges, IsRequired: false },
        ],
      },
      { Type: 'Video', Codec: 'av1', Conditions: [{ Condition: 'EqualsAny', Property: 'VideoRangeType', Value: ranges, IsRequired: false }] },
    ],
    SubtitleProfiles: [
      ...['vtt', 'webvtt', 'srt', 'subrip', 'ass', 'ssa', 'mov_text', 'ttml'].map((Format) => ({ Format, Method: 'External' })),
      ...['pgssub', 'pgs', 'dvdsub', 'dvbsub', 'vobsub'].map((Format) => ({ Format, Method: 'Encode' })),
    ],
    ResponseProfiles: [],
  };
}
