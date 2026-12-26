// Recorded by running qa-m23-w2b-s4-lemnaria-states.adversarial.test.ts with QA_S4_RECORD set, over the parent of S4's
// four changed modules (`git show 0226b658~1`), in the tree of 2026-12-23. Never regenerate it from the tree's own modules.
export const RECORDED_BY_THE_PARENT_COMMIT: Readonly<Record<string, unknown>> =
  {
    "everything set": {
      status: 200,
      answers: [
        {
          status: 200,
          body: {
            status: "done",
            organizations: [
              {
                status: "sent",
                kitchenCount: 1,
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [
        {
          keys: ["from", "to", "subject", "text", "messageId", "html"],
          from: "Orders.Desk@Mail.Example.COM",
          to: "Shop.Inbox@Bücher.Example",
          subject:
            "cf46b52695ec524f86123ff14c96ff74b86566e27a74ca4f7e8c3ca7b1cb817b",
          messageId:
            "<84adb6edf2b23cc46427fafc7678748e344a41a06ee7d000a9343d27e8d7e353@mail.example.com>",
          text: "5c99ac8b195dbbc793c3efa971280289d60de39b6871354bda3ecfe828cb5aa0",
          html: "62ab5e9b0ceb33cdfdeac2d5a55a57c71024bcffa25ca69f09db87930b337b3c",
        },
      ],
      lines: [],
      rounds: 1,
    },
    "no mail account": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_MAIL_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_MAIL_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "no app password": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_MAIL_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_MAIL_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "no inbox": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_MAIL_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_MAIL_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "an app password with a space": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_MAIL_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_MAIL_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "an inbox that is no address": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_MAIL_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_MAIL_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "an inbox that is a list": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_MAIL_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_MAIL_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "no origin": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "an origin over http": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "an origin with a trailing slash": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "an origin with a path": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "an origin in capitals": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "an origin that is loopback": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "an origin that is the shell's leftover": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_ORIGIN_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "neither mail nor origin": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_MAIL_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_MAIL_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "the e2e fake, with an origin": {
      status: 200,
      answers: [
        {
          status: 200,
          body: {
            status: "done",
            organizations: [
              {
                status: "sent",
                kitchenCount: 1,
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [],
      rounds: 1,
    },
    "the e2e fake, with a loopback origin": {
      status: 200,
      answers: [
        {
          status: 200,
          body: {
            status: "done",
            organizations: [
              {
                status: "sent",
                kitchenCount: 1,
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [],
      rounds: 1,
    },
    "the e2e fake beside a mail account": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_MAIL_UNAVAILABLE",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_MAIL_UNAVAILABLE",
            organizationId: 2,
          },
        ],
      ],
      rounds: 0,
    },
    "no kitchen": {
      status: 200,
      answers: [
        {
          status: 200,
          body: {
            status: "done",
            organizations: [
              {
                status: "nothing-to-send",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [],
      lines: [],
      rounds: 1,
    },
    "thirty kitchens": {
      status: 200,
      answers: [
        {
          status: 200,
          body: {
            status: "done",
            organizations: [
              {
                status: "sent",
                kitchenCount: 30,
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [
        {
          keys: ["from", "to", "subject", "text", "messageId", "html"],
          from: "Orders.Desk@Mail.Example.COM",
          to: "Shop.Inbox@Bücher.Example",
          subject:
            "5d3e5f182a1b12dfd7e124372e5a5b4dd242f5cdea23911b8b3009cbcba6ca76",
          messageId:
            "<84adb6edf2b23cc46427fafc7678748e344a41a06ee7d000a9343d27e8d7e353@mail.example.com>",
          text: "974d87d322bc4381a244e49af0022e140730c9d5ff306be292111cd934980c35",
          html: "5cad4c559d691d3bb6d4e0fe5bd8445b4d817aaff3c08e421f234f1ab5189f69",
        },
      ],
      lines: [],
      rounds: 1,
    },
    "the library rejects": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_SEND_FAILED",
                mailFailure: "unreachable",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [
        {
          keys: ["from", "to", "subject", "text", "messageId", "html"],
          from: "Orders.Desk@Mail.Example.COM",
          to: "Shop.Inbox@Bücher.Example",
          subject:
            "cf46b52695ec524f86123ff14c96ff74b86566e27a74ca4f7e8c3ca7b1cb817b",
          messageId:
            "<84adb6edf2b23cc46427fafc7678748e344a41a06ee7d000a9343d27e8d7e353@mail.example.com>",
          text: "5c99ac8b195dbbc793c3efa971280289d60de39b6871354bda3ecfe828cb5aa0",
          html: "62ab5e9b0ceb33cdfdeac2d5a55a57c71024bcffa25ca69f09db87930b337b3c",
        },
      ],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_SEND_FAILED",
            mailFailure: "unreachable",
            organizationId: 2,
          },
        ],
      ],
      rounds: 1,
    },
    "the library refuses the recipient": {
      status: 503,
      answers: [
        {
          status: 503,
          body: {
            status: "failed",
            organizations: [
              {
                status: "failed",
                errorCode: "DIGEST_SEND_FAILED",
                mailFailure: "unreadable-answer",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [
        {
          keys: ["from", "to", "subject", "text", "messageId", "html"],
          from: "Orders.Desk@Mail.Example.COM",
          to: "Shop.Inbox@Bücher.Example",
          subject:
            "cf46b52695ec524f86123ff14c96ff74b86566e27a74ca4f7e8c3ca7b1cb817b",
          messageId:
            "<84adb6edf2b23cc46427fafc7678748e344a41a06ee7d000a9343d27e8d7e353@mail.example.com>",
          text: "5c99ac8b195dbbc793c3efa971280289d60de39b6871354bda3ecfe828cb5aa0",
          html: "62ab5e9b0ceb33cdfdeac2d5a55a57c71024bcffa25ca69f09db87930b337b3c",
        },
      ],
      lines: [
        [
          "[staff-change-digest]",
          {
            status: "failed",
            errorCode: "DIGEST_SEND_FAILED",
            mailFailure: "unreadable-answer",
            organizationId: 2,
          },
        ],
      ],
      rounds: 1,
    },
    "a second run on the same day": {
      status: 200,
      answers: [
        {
          status: 200,
          body: {
            status: "done",
            organizations: [
              {
                status: "sent",
                kitchenCount: 1,
                organizationId: 2,
              },
            ],
          },
        },
        {
          status: 200,
          body: {
            status: "done",
            organizations: [
              {
                status: "already-claimed",
                organizationId: 2,
              },
            ],
          },
        },
      ],
      options: [
        {
          keys: ["from", "to", "subject", "text", "messageId", "html"],
          from: "Orders.Desk@Mail.Example.COM",
          to: "Shop.Inbox@Bücher.Example",
          subject:
            "cf46b52695ec524f86123ff14c96ff74b86566e27a74ca4f7e8c3ca7b1cb817b",
          messageId:
            "<84adb6edf2b23cc46427fafc7678748e344a41a06ee7d000a9343d27e8d7e353@mail.example.com>",
          text: "5c99ac8b195dbbc793c3efa971280289d60de39b6871354bda3ecfe828cb5aa0",
          html: "62ab5e9b0ceb33cdfdeac2d5a55a57c71024bcffa25ca69f09db87930b337b3c",
        },
      ],
      lines: [],
      rounds: 1,
    },
  };
