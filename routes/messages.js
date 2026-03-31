var express = require('express');
var mongoose = require('mongoose');
var router = express.Router();

let messageModel = require('../schemas/messages');
let userModel = require('../schemas/users');
let { CheckLogin } = require('../utils/authHandler');
let { uploadFile } = require('../utils/uploadHandler');

function isValidMessageContent(messageContent) {
  if (!messageContent || typeof messageContent !== 'object') {
    return false;
  }

  if (!['file', 'text'].includes(messageContent.type)) {
    return false;
  }

  if (typeof messageContent.text !== 'string' || !messageContent.text.trim()) {
    return false;
  }

  return true;
}

function normalizeMessageContent(req) {
  if (req.file) {
    return {
      type: 'file',
      text: `/api/v1/upload/${req.file.filename}`
    };
  }

  let { messageContent } = req.body;
  if (typeof messageContent === 'string') {
    try {
      messageContent = JSON.parse(messageContent);
    } catch (error) {
      return null;
    }
  }

  if (!isValidMessageContent(messageContent)) {
    return null;
  }

  return {
    type: messageContent.type,
    text: messageContent.text.trim()
  };
}

function getReceiverId(req) {
  if (req.body && req.body.to) {
    return req.body.to;
  }

  if (req.params && req.params.userId) {
    return req.params.userId;
  }

  return null;
}

async function createMessage(req, res) {
  try {
    let currentUserId = req.user._id;
    let otherUserId = getReceiverId(req);

    if (!mongoose.Types.ObjectId.isValid(otherUserId)) {
      return res.status(400).send({ message: 'userID khong hop le' });
    }

    let normalizedMessageContent = normalizeMessageContent(req);

    if (!normalizedMessageContent) {
      return res.status(400).send({
        message: 'neu gui file thi dung field file, neu gui text thi messageContent phai co type la file hoac text va text khong duoc rong'
      });
    }

    let receiver = await userModel.findOne({
      _id: otherUserId,
      isDeleted: false
    });

    if (!receiver) {
      return res.status(404).send({ message: 'khong tim thay user nhan' });
    }

    let newMessage = new messageModel({
      from: currentUserId,
      to: otherUserId,
      messageContent: normalizedMessageContent
    });

    await newMessage.save();
    await newMessage.populate('from', 'username email fullName avatarUrl');
    await newMessage.populate('to', 'username email fullName avatarUrl');

    return res.send(newMessage);
  } catch (err) {
    return res.status(400).send({ message: err.message });
  }
}

router.get('/', CheckLogin, async function (req, res, next) {
  try {
    let currentUserId = req.user._id.toString();
    let messages = await messageModel
      .find({
        $or: [
          { from: currentUserId },
          { to: currentUserId }
        ]
      })
      .sort({ createdAt: -1 })
      .populate('from', 'username email fullName avatarUrl')
      .populate('to', 'username email fullName avatarUrl');

    let conversationMap = new Map();

    for (const message of messages) {
      let otherUser =
        message.from._id.toString() === currentUserId ? message.to : message.from;
      let otherUserId = otherUser._id.toString();

      if (!conversationMap.has(otherUserId)) {
        conversationMap.set(otherUserId, {
          otherUser: otherUser,
          lastMessage: message
        });
      }
    }

    res.send(Array.from(conversationMap.values()));
  } catch (err) {
    res.status(400).send({ message: err.message });
  }
});

router.get('/:userId', CheckLogin, async function (req, res, next) {
  try {
    let currentUserId = req.user._id.toString();
    let otherUserId = req.params.userId;

    if (!mongoose.Types.ObjectId.isValid(otherUserId)) {
      return res.status(400).send({ message: 'userID khong hop le' });
    }

    let messages = await messageModel
      .find({
        $or: [
          { from: currentUserId, to: otherUserId },
          { from: otherUserId, to: currentUserId }
        ]
      })
      .sort({ createdAt: 1 })
      .populate('from', 'username email fullName avatarUrl')
      .populate('to', 'username email fullName avatarUrl');

    res.send(messages);
  } catch (err) {
    res.status(400).send({ message: err.message });
  }
});

router.post('/', CheckLogin, uploadFile.single('file'), async function (req, res, next) {
  return createMessage(req, res);
});

router.post('/:userId', CheckLogin, uploadFile.single('file'), async function (req, res, next) {
  req.body.to = req.params.userId;
  return createMessage(req, res);
});

module.exports = router;
