// Bloxd replay decoder — original BloxdTools implementation.
//
// Format facts for .bloxdreplay (version 9):
//   [0]      version byte (must be 9)
//   [1..3]   reserved / padding
//   [4..]    payload = [12-byte nonce][ciphertext]
// The ciphertext is a raw-deflate stream XORed with a ChaCha20 keystream
// (fixed8-word key, the nonce above, counter starting at1).
// The decompressed payload is a single Apache Avro binary-encoded record whose
// schema is embedded below as data. Avro encoding follows the public Apache
// Avro specification: zigzag base-128 "longs", little-endian float/double,
// block-framed arrays/maps, and index-tagged unions.
//
// This file contains no third-party code.

(function () {
  'use strict';

  /* Filled in with the replay schema data (see build note in repo history). */
  const REPLAY_SCHEMA = {
 "type": "record",
 "name": "RecordingState",
 "fields": [
  {
   "name": "meta",
   "type": {
    "type": "record",
    "name": "RecordingMeta",
    "fields": [
     {
      "name": "formatVersion",
      "type": "int"
     },
     {
      "name": "recordedAt",
      "type": "string"
     },
     {
      "name": "ak",
      "type": "int"
     },
     {
      "name": "keyframeIntervalTicks",
      "type": "int"
     },
     {
      "name": "gameNameWithVariation",
      "type": "string"
     },
     {
      "name": "lobbyName",
      "type": "string"
     },
     {
      "name": "gameName",
      "type": "string"
     },
     {
      "name": "variation",
      "type": [
       "null",
       "string"
      ],
      "default": null
     },
     {
      "name": "lobbyType",
      "type": "int"
     },
     {
      "name": "localPlayerEntityId",
      "type": "string"
     },
     {
      "name": "serverPlayerEntityId",
      "type": "string"
     }
    ]
   }
  },
  {
   "name": "initialChunks",
   "type": {
    "type": "array",
    "items": {
     "type": "record",
     "name": "InitialChunk",
     "fields": [
      {
       "name": "chunkPos",
       "type": {
        "type": "array",
        "items": "int"
       }
      },
      {
       "name": "rle",
       "type": "bytes"
      },
      {
       "name": "sharedBlockData",
       "type": "string"
      }
     ]
    }
   }
  },
  {
   "name": "ticks",
   "type": {
    "type": "array",
    "items": {
     "type": "record",
     "name": "RecordingTick",
     "fields": [
      {
       "name": "entities",
       "type": {
        "type": "map",
        "values": {
         "type": "array",
         "items": {
          "type": "record",
          "name": "EntityDeltaEntry",
          "fields": [
           {
            "name": "i",
            "type": "int"
           },
           {
            "name": "v",
            "type": [
             "null",
             {
              "type": "record",
              "name": "EV_boolean",
              "fields": [
               {
                "name": "x",
                "type": "boolean"
               }
              ]
             },
             {
              "type": "record",
              "name": "EV_double",
              "fields": [
               {
                "name": "x",
                "type": "double"
               }
              ]
             },
             {
              "type": "record",
              "name": "EV_string",
              "fields": [
               {
                "name": "x",
                "type": "string"
               }
              ]
             },
             {
              "type": "record",
              "name": "EV_doubleArr",
              "fields": [
               {
                "name": "x",
                "type": {
                 "type": "array",
                 "items": "double"
                }
               }
              ]
             },
             {
              "type": "record",
              "name": "EV_armour",
              "fields": [
               {
                "name": "x",
                "type": {
                 "type": "map",
                 "values": {
                  "type": "record",
                  "name": "RecordedArmourPiece",
                  "fields": [
                   {
                    "name": "itemName",
                    "type": "string"
                   },
                   {
                    "name": "enchantmentTier",
                    "type": [
                     "null",
                     "string"
                    ],
                    "default": null
                   }
                  ]
                 }
                }
               }
              ]
             },
             {
              "type": "record",
              "name": "EV_other",
              "fields": [
               {
                "name": "x",
                "type": {
                 "type": "array",
                 "items": {
                  "type": "record",
                  "name": "OtherEntityDeltaEntry",
                  "fields": [
                   {
                    "name": "i",
                    "type": "int"
                   },
                   {
                    "name": "v",
                    "type": [
                     "null",
                     {
                      "type": "record",
                      "name": "OEV_boolean",
                      "fields": [
                       {
                        "name": "x",
                        "type": "boolean"
                       }
                      ]
                     },
                     {
                      "type": "record",
                      "name": "OEV_int",
                      "fields": [
                       {
                        "name": "x",
                        "type": "int"
                       }
                      ]
                     },
                     {
                      "type": "record",
                      "name": "OEV_double",
                      "fields": [
                       {
                        "name": "x",
                        "type": "double"
                       }
                      ]
                     },
                     {
                      "type": "record",
                      "name": "OEV_string",
                      "fields": [
                       {
                        "name": "x",
                        "type": "string"
                       }
                      ]
                     },
                     {
                      "type": "record",
                      "name": "OEV_stringArr",
                      "fields": [
                       {
                        "name": "x",
                        "type": {
                         "type": "array",
                         "items": "string"
                        }
                       }
                      ]
                     },
                     {
                      "type": "record",
                      "name": "OEV_meshScaling",
                      "fields": [
                       {
                        "name": "x",
                        "type": {
                         "type": "map",
                         "values": {
                          "type": "array",
                          "items": "double"
                         }
                        }
                       }
                      ]
                     }
                    ]
                   }
                  ]
                 }
                }
               }
              ]
             },
             {
              "type": "record",
              "name": "EV_cosmetics",
              "fields": [
               {
                "name": "x",
                "type": {
                 "type": "map",
                 "values": "string"
                }
               }
              ]
             }
            ]
           }
          ]
         }
        }
       }
      },
      {
       "name": "items",
       "type": {
        "type": "map",
        "values": {
         "type": "array",
         "items": {
          "type": "record",
          "name": "ItemDeltaEntry",
          "fields": [
           {
            "name": "i",
            "type": "int"
           },
           {
            "name": "v",
            "type": [
             "null",
             {
              "type": "record",
              "name": "IV_int",
              "fields": [
               {
                "name": "x",
                "type": "int"
               }
              ]
             },
             {
              "type": "record",
              "name": "IV_string",
              "fields": [
               {
                "name": "x",
                "type": "string"
               }
              ]
             },
             {
              "type": "record",
              "name": "IV_double",
              "fields": [
               {
                "name": "x",
                "type": "double"
               }
              ]
             },
             {
              "type": "record",
              "name": "IV_doubleArr",
              "fields": [
               {
                "name": "x",
                "type": {
                 "type": "array",
                 "items": "double"
                }
               }
              ]
             }
            ]
           }
          ]
         }
        }
       }
      },
      {
       "name": "camera",
       "type": {
        "type": "record",
        "name": "ReplayCameraState",
        "fields": [
         {
          "name": "position",
          "type": {
           "type": "array",
           "items": "double"
          }
         },
         {
          "name": "direction",
          "type": {
           "type": "array",
           "items": "double"
          }
         },
         {
          "name": "firstPerson",
          "type": "boolean"
         },
         {
          "name": "aiming",
          "type": "boolean"
         },
         {
          "name": "reloading",
          "type": "boolean"
         },
         {
          "name": "charging",
          "type": "boolean"
         }
        ]
       }
      },
      {
       "name": "hotbar",
       "type": [
        "null",
        {
         "type": "record",
         "name": "HotbarFieldDelta",
         "fields": [
          {
           "name": "fullSlotsArray",
           "type": "boolean"
          },
          {
           "name": "entries",
           "type": {
            "type": "array",
            "items": {
             "type": "record",
             "name": "HotbarDeltaEntry",
             "fields": [
              {
               "name": "i",
               "type": "int"
              },
              {
               "name": "v",
               "type": [
                "null",
                {
                 "type": "record",
                 "name": "HV_int",
                 "fields": [
                  {
                   "name": "x",
                   "type": "int"
                  }
                 ]
                },
                {
                 "type": "record",
                 "name": "HV_slots",
                 "fields": [
                  {
                   "name": "x",
                   "type": {
                    "type": "map",
                    "values": [
                     "null",
                     {
                      "type": "record",
                      "name": "RecordedHotbarSlot",
                      "fields": [
                       {
                        "name": "name",
                        "type": "string"
                       },
                       {
                        "name": "amount",
                        "type": [
                         "null",
                         "int"
                        ],
                        "default": null
                       },
                       {
                        "name": "attributes",
                        "type": "string"
                       }
                      ]
                     }
                    ]
                   }
                  }
                 ]
                }
               ]
              }
             ]
            }
           }
          }
         ]
        }
       ],
       "default": null
      },
      {
       "name": "playerHud",
       "type": [
        "null",
        {
         "type": "array",
         "items": {
          "type": "record",
          "name": "PlayerHudDeltaEntry",
          "fields": [
           {
            "name": "i",
            "type": "int"
           },
           {
            "name": "v",
            "type": [
             "null",
             "int",
             "double"
            ]
           }
          ]
         }
        }
       ],
       "default": null
      },
      {
       "name": "effects",
       "type": [
        "null",
        {
         "type": "array",
         "items": {
          "type": "record",
          "name": "ReplayActiveEffect",
          "fields": [
           {
            "name": "Fj",
            "type": "string"
           },
           {
            "name": "name",
            "type": "string"
           },
           {
            "name": "icon",
            "type": "string"
           },
           {
            "name": "level",
            "type": "float"
           },
           {
            "name": "displayName",
            "type": [
             "null",
             "string"
            ],
            "default": null
           },
           {
            "name": "endTick",
            "type": [
             "null",
             "int"
            ],
            "default": null
           },
           {
            "name": "showInNametag",
            "type": "boolean"
           }
          ]
         }
        }
       ],
       "default": null
      },
      {
       "name": "uiElements",
       "type": {
        "type": "array",
        "items": {
         "type": "record",
         "name": "UiElementsDeltaEntry",
         "fields": [
          {
           "name": "i",
           "type": "int"
          },
          {
           "name": "v",
           "type": [
            "null",
            "string"
           ]
          }
         ]
        }
       }
      },
      {
       "name": "environment",
       "type": {
        "type": "array",
        "items": {
         "type": "record",
         "name": "EnvironmentDeltaEntry",
         "fields": [
          {
           "name": "i",
           "type": "int"
          },
          {
           "name": "v",
           "type": [
            "null",
            {
             "type": "record",
             "name": "EnvV_string",
             "fields": [
              {
               "name": "x",
               "type": "string"
              }
             ]
            },
            {
             "type": "record",
             "name": "EnvV_double",
             "fields": [
              {
               "name": "x",
               "type": "double"
              }
             ]
            },
            {
             "type": "record",
             "name": "EnvV_doubleArr",
             "fields": [
              {
               "name": "x",
               "type": {
                "type": "array",
                "items": "double"
               }
              }
             ]
            },
            {
             "type": "record",
             "name": "EnvV_boolean",
             "fields": [
              {
               "name": "x",
               "type": "boolean"
              }
             ]
            }
           ]
          }
         ]
        }
       }
      },
      {
       "name": "structuralEvents",
       "type": {
        "type": "array",
        "items": [
         {
          "name": "wL",
          "type": "record",
          "fields": [
           {
            "name": "pos",
            "type": {
             "type": "array",
             "items": "int"
            }
           },
           {
            "name": "fromBlockId",
            "type": "int"
           },
           {
            "name": "toBlockId",
            "type": "int"
           },
           {
            "name": "fromBlockData",
            "type": [
             "null",
             "string"
            ],
            "default": null
           },
           {
            "name": "toBlockData",
            "type": [
             "null",
             "string"
            ],
            "default": null
           }
          ]
         },
         {
          "name": "setBlockData",
          "type": "record",
          "fields": [
           {
            "name": "pos",
            "type": {
             "type": "array",
             "items": "int"
            }
           },
           {
            "name": "fromBlockData",
            "type": [
             "null",
             "string"
            ],
            "default": null
           },
           {
            "name": "toBlockData",
            "type": [
             "null",
             "string"
            ],
            "default": null
           }
          ]
         },
         {
          "name": "chunkAdded",
          "type": "record",
          "fields": [
           {
            "name": "chunkX",
            "type": "int"
           },
           {
            "name": "chunkY",
            "type": "int"
           },
           {
            "name": "chunkZ",
            "type": "int"
           },
           {
            "name": "rle",
            "type": "bytes"
           },
           {
            "name": "sharedBlockData",
            "type": "string"
           }
          ]
         },
         {
          "name": "chunkRemoved",
          "type": "record",
          "fields": [
           {
            "name": "chunkX",
            "type": "int"
           },
           {
            "name": "chunkY",
            "type": "int"
           },
           {
            "name": "chunkZ",
            "type": "int"
           },
           {
            "name": "rle",
            "type": "bytes"
           },
           {
            "name": "sharedBlockData",
            "type": "string"
           }
          ]
         }
        ]
       }
      },
      {
       "name": "ephemeralEvents",
       "type": {
        "type": "array",
        "items": [
         {
          "name": "playSound",
          "type": "record",
          "fields": [
           {
            "name": "xT",
            "type": "string"
           },
           {
            "name": "volume",
            "type": "double"
           },
           {
            "name": "rate",
            "type": "double"
           },
           {
            "name": "GT",
            "type": [
             "null",
             {
              "type": "record",
              "name": "SoundPosSettings",
              "fields": [
               {
                "name": "BT",
                "type": [
                 "null",
                 "string",
                 {
                  "type": "array",
                  "items": "double"
                 }
                ],
                "default": null
               },
               {
                "name": "qT",
                "type": [
                 "null",
                 "double"
                ],
                "default": null
               },
               {
                "name": "ZT",
                "type": [
                 "null",
                 "double"
                ],
                "default": null
               }
              ]
             }
            ],
            "default": null
           }
          ]
         },
         {
          "name": "animateEntity",
          "type": "record",
          "fields": [
           {
            "name": "fD",
            "type": "string"
           },
           {
            "name": "qC",
            "type": "int"
           },
           {
            "name": "animationScript",
            "type": [
             "null",
             "string"
            ]
           },
           {
            "name": "ZC",
            "type": "double"
           },
           {
            "name": "pC",
            "type": "double"
           }
          ]
         },
         {
          "name": "bullet",
          "type": "record",
          "fields": [
           {
            "name": "VH",
            "type": "string"
           },
           {
            "name": "bulletDirections",
            "type": {
             "type": "array",
             "items": {
              "type": "array",
              "items": "double"
             }
            }
           }
          ]
         },
         {
          "name": "lifeformHealth",
          "type": "record",
          "fields": [
           {
            "name": "Fj",
            "type": "string"
           },
           {
            "name": "ST",
            "type": [
             "null",
             "double"
            ],
            "default": null
           },
           {
            "name": "fT",
            "type": [
             "null",
             "double"
            ],
            "default": null
           }
          ]
         },
         {
          "name": "particleEffectPlayed",
          "type": "record",
          "fields": [
           {
            "name": "opts",
            "type": "string"
           }
          ]
         },
         {
          "name": "flyingMiddleText",
          "type": "record",
          "fields": [
           {
            "name": "content",
            "type": "string"
           },
           {
            "name": "Js",
            "type": "double"
           },
           {
            "name": "angle",
            "type": "double"
           },
           {
            "name": "ys",
            "type": "int"
           }
          ]
         },
         {
          "name": "playerKilled",
          "type": "record",
          "fields": [
           {
            "name": "deadEId",
            "type": "string"
           },
           {
            "name": "killerEId",
            "type": "string"
           },
           {
            "name": "withItem",
            "type": "string"
           },
           {
            "name": "killstreak",
            "type": "int"
           }
          ]
         },
         {
          "name": "customKillfeed",
          "type": "record",
          "fields": [
           {
            "name": "killer",
            "type": {
             "type": "record",
             "name": "RecordedKillfeedParty",
             "fields": [
              {
               "name": "eId",
               "type": [
                "null",
                "string"
               ],
               "default": null
              },
              {
               "name": "name",
               "type": [
                "null",
                "string"
               ],
               "default": null
              },
              {
               "name": "colour",
               "type": [
                "null",
                "string"
               ],
               "default": null
              }
             ]
            }
           },
           {
            "name": "victim",
            "type": "RecordedKillfeedParty"
           },
           {
            "name": "withItem",
            "type": "string"
           }
          ]
         }
        ]
       }
      }
     ]
    }
   }
  },
  {
   "name": "editState",
   "type": {
    "type": "record",
    "name": "ReplayEditState",
    "fields": [
     {
      "name": "cameraKeyframes",
      "type": {
       "type": "array",
       "items": {
        "type": "record",
        "name": "ReplayCameraKeyframe",
        "fields": [
         {
          "name": "kj",
          "type": "int"
         },
         {
          "name": "position",
          "type": {
           "type": "array",
           "items": "double"
          }
         },
         {
          "name": "direction",
          "type": {
           "type": "array",
           "items": "double"
          }
         },
         {
          "name": "easing",
          "type": {
           "type": "array",
           "items": "double"
          }
         }
        ]
       }
      }
     },
     {
      "name": "playbackMark",
      "type": [
       "null",
       {
        "type": "record",
        "name": "ReplayPlaybackMark",
        "fields": [
         {
          "name": "inTick",
          "type": "int"
         },
         {
          "name": "outTick",
          "type": "int"
         }
        ]
       }
      ],
      "default": null
     }
    ]
   }
  }
 ]
};

  // Walk the schema once so named records can be referenced by name anywhere.
  function buildRegistry(schema, reg) {
    if (Array.isArray(schema)) {
      for (const s of schema) buildRegistry(s, reg);
    } else if (schema && typeof schema === 'object') {
      if (schema.name && (schema.type === 'record' || schema.type === 'enum' || schema.type === 'fixed')) {
        reg.set(schema.name, schema);
      }
      if (schema.type === 'record') {
        for (const f of schema.fields) buildRegistry(f.type, reg);
      } else if (schema.type === 'array') {
        buildRegistry(schema.items, reg);
      } else if (schema.type === 'map') {
        buildRegistry(schema.values, reg);
      }
    }
    return reg;
  }

  class Cursor {
    constructor(buf) {
      this.b = buf;
      this.p = 0;
      this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      this.text = new TextDecoder('utf-8');
      this.reg = buildRegistry(REPLAY_SCHEMA, new Map());
    }

    // Avro "long"/"int": zigzag over base-128 groups (≤5 bytes fast path,
    // BigInt path for larger magnitudes, capped at the spec's 10 bytes).
    readLong() {
      const start = this.p;
      let n = 0, mul = 1;
      for (let i = 0; i < 5; i++) {
        if (this.p >= this.b.length) throw new Error('Truncated Avro integer');
        const x = this.b[this.p++];
        n += (x & 0x7f) * mul;
        if (x < 0x80) return n % 2 === 0 ? n / 2 : -(n + 1) / 2;
        mul *= 128;
      }
      this.p = start;
      let bi = 0n, shift = 0n;
      for (let i = 0; i < 10; i++) {
        if (this.p >= this.b.length) throw new Error('Truncated Avro integer');
        const x = this.b[this.p++];
        bi |= BigInt(x & 0x7f) << shift;
        if (x < 0x80) {
          const v = (bi & 1n) ? -((bi >> 1n) + 1n) : bi >> 1n;
          const num = Number(v);
          if (!Number.isSafeInteger(num)) throw new Error('Integer overflow');
          return num;
        }
        shift += 7n;
      }
      throw new Error('Invalid Avro integer');
    }

    readBytes() {
      const len = this.readLong();
      if (len < 0 || this.p + len > this.b.length) throw new Error('Invalid byte length');
      const out = this.b.subarray(this.p, this.p + len);
      this.p += len;
      return out;
    }

    readFloat() { const v = this.dv.getFloat32(this.p, true); this.p += 4; return v; }
    readDouble() { const v = this.dv.getFloat64(this.p, true); this.p += 8; return v; }

    readBoolean() {
      if (this.p >= this.b.length) throw new Error('Truncated Avro boolean');
      return this.b[this.p++] !== 0;
    }

    read(t) {
      if (t === 'null') return null;
      if (t === 'int' || t === 'long') return this.readLong();
      if (t === 'float') return this.readFloat();
      if (t === 'double') return this.readDouble();
      if (t === 'boolean') return this.readBoolean();
      if (t === 'bytes') return this.readBytes();
      if (t === 'string') return this.text.decode(this.readBytes());

      if (typeof t === 'string') {
        const named = this.reg.get(t);
        if (named) return this.read(named);
        throw new Error('Unknown Avro type: ' + t);
      }

      if (Array.isArray(t)) {
        // union: branch index, then value; non-null branches are wrapped in an
        // object keyed by the branch name (e.g. { chunkAdded: {...} }).
        const idx = this.readLong();
        if (idx < 0 || idx >= t.length) throw new Error('Invalid union index');
        const branch = t[idx];
        const v = this.read(branch);
        if (branch === 'null') return null;
        const key = typeof branch === 'string' ? branch : (branch.name || branch.type);
        return { [key]: v };
      }

      if (t && typeof t === 'object') {
        if (t.type === 'record') {
          const o = {};
          for (const f of t.fields) o[f.name] = this.read(f.type);
          return o;
        }
        if (t.type === 'array') {
          const out = [];
          for (;;) {
            let count = this.readLong();
            if (count === 0) break;
            if (count < 0) { count = -count; this.readLong(); /* skip block byte size */ }
            for (let i = 0; i < count; i++) out.push(this.read(t.items));
          }
          return out;
        }
        if (t.type === 'map') {
          const out = {};
          for (;;) {
            let count = this.readLong();
            if (count === 0) break;
            if (count < 0) { count = -count; this.readLong(); }
            for (let i = 0; i < count; i++) {
              out[this.text.decode(this.readBytes())] = this.read(t.values);
            }
          }
          return out;
        }
        if (t.type === 'enum') {
          const i = this.readLong();
          if (i < 0 || i >= t.symbols.length) throw new Error('Invalid enum index');
          return t.symbols[i];
        }
        if (t.type === 'fixed') {
          const len = this.readLong();
          if (len !== t.size) throw new Error('Invalid fixed size');
          return this.readBytes();
        }
      }
      throw new Error('Unsupported Avro schema');
    }
  }

  // ChaCha20 (RFC 8439) keystream. The replay container XORs a raw-deflate
  // stream with this keystream, keyed by a fixed32-byte (8-word) version key
  // and seeded with the12-byte nonce that prefixes the payload. The counter
  // starts at1 (block0 is skipped), words are little-endian.
  const REPLAY_KEY = new Uint32Array([
    1314279875, 2750132905, 2733256407, 2122052505,
    1907294364, 4052587172, 1832435061, 1355114177,
  ]);

  function chacha20Block(key, nonceWords, counter, out) {
    const s = new Uint32Array(16);
    s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
    s.set(key, 4);
    s[12] = counter >>> 0;
    s[13] = nonceWords[0]; s[14] = nonceWords[1]; s[15] = nonceWords[2];
    const w = Uint32Array.from(s);
    const rotl = (a, n) => ((a << n) | (a >>> (32 - n))) >>> 0;
    const qr = (a, b, c, d) => {
      w[a] = (w[a] + w[b]) >>> 0; w[d] = rotl(w[d] ^ w[a], 16);
      w[c] = (w[c] + w[d]) >>> 0; w[b] = rotl(w[b] ^ w[c], 12);
      w[a] = (w[a] + w[b]) >>> 0; w[d] = rotl(w[d] ^ w[a], 8);
      w[c] = (w[c] + w[d]) >>> 0; w[b] = rotl(w[b] ^ w[c], 7);
    };
    for (let i = 0; i < 10; i++) {
      qr(0, 4, 8, 12); qr(1, 5, 9, 13); qr(2, 6, 10, 14); qr(3, 7, 11, 15);
      qr(0, 5, 10, 15); qr(1, 6, 11, 12); qr(2, 7, 8, 13); qr(3, 4, 9, 14);
    }
    for (let i = 0; i < 16; i++) out[i] = (w[i] + s[i]) >>> 0;
  }

  function decryptPayload(nonce, ciphertext) {
    const nonceWords = new Uint32Array(3);
    for (let i = 0; i < 3; i++) {
      const o = i * 4;
      nonceWords[i] = (nonce[o] | (nonce[o + 1] << 8) |
        (nonce[o + 2] << 16) | (nonce[o + 3] << 24)) >>> 0;
    }
    const out = new Uint8Array(ciphertext.length);
    const block = new Uint32Array(16);
    const blockBytes = new Uint8Array(block.buffer);
    let pos = 0;
    let counter = 1;
    while (pos < ciphertext.length) {
      chacha20Block(REPLAY_KEY, nonceWords, counter++, block);
      const n = Math.min(64, ciphertext.length - pos);
      for (let i = 0; i < n; i++) out[pos + i] = ciphertext[pos + i] ^ blockBytes[i];
      pos += n;
    }
    return out;
  }

  async function inflatePayload(bytes) {
    // The container always uses raw deflate; a zlib-wrapped stream is accepted
    // as a fallback in case the format ever changes.
    try {
      const ds = new DecompressionStream('deflate-raw');
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (e) {
      const ds = new DecompressionStream('deflate');
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
  }

  async function decodeReplay(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.byteLength < 4) throw new Error('File too small');
    if (bytes[0] !== 9) throw new Error('Only replay version 9 is supported');
    const payload = bytes.subarray(4);
    if (payload.byteLength < 12) throw new Error('Replay file is corrupt or truncated');
    const plain = decryptPayload(payload.subarray(0, 12), payload.subarray(12));
    const raw = await inflatePayload(plain);
    const cur = new Cursor(raw);
    const out = cur.read(REPLAY_SCHEMA);
    if (cur.p !== raw.length) throw new Error('Replay has trailing unparsed bytes');
    return out;
  }

  window.ReplayDecoder = { decodeReplay };
})();
