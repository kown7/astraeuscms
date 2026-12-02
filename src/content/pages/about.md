---
title: About
description: A little about this project.
---

This is a simple, independent CMS that brings you the power and safety of (free) static site hosting with a modern and sleek CMS.

It currently is tested using GitHub Pages and Cloudflare Workers.

This site is currently being dog-fed on a Pixel 10 mobile phone to see how good the concept works.

The concept is as follows:

1. The git repo is part of the site build and as such can be edited in the browser 

2. All changes in the admin section are stored locally in the browser and must be committed 

3. The modified repo can then be downloaded and pushed locally with a SSH key or PAT.

   * or the local commits can be replayed through GitHub's REST interface.
   * CORS prohibits remote pushes to most HTTPS git host
   * SSH from JavaScript doesn't work afaik 

The simplest way to get started is to just start [editing in the backend](/admin), download and push the build to your webhoster of choice.
